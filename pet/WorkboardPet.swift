// Workboard Pet: a small always-on-top desktop pet that shows the Workboard state without opening DSH.
//
//   happy (green)   everything is fine
//   alarm (red)     a PR failure I have not acknowledged yet (CI / Jenkins / deployment); badge "PR n"
//   watching (amber) PRs are still failing but I marked them as read; gray badge "PR n"
//   excited (blue)  someone assigned me an issue or mentioned me in Jira; badges "+n" / "@n"
//   confused (gray) the last refresh failed
//
// Data: the pet follows the Workboard board. While DSH runs, the plugin writes its snapshot to
// <dshHome>/plugins/dsh-plugin-workboard/data.json; the pet watches that file (and settings.json) and shows exactly
// what the board shows. When that snapshot is stale (DSH not running), the pet fetches by itself with the plugin CLI
// (node lib/cli.js) at the board's refresh interval. Configured in ~/.config/workboard-pet/config.json:
//   { "node": "/path/to/node", "cli": "/path/to/lib/cli.js", "dshHome": "/path/to/dsh/home" }
// The board settings (what is shown, badges, refresh interval) also apply to the pet.
// Click the pet for the list (items open in the browser), drag it anywhere, right-click for the same menu.

import AppKit

// MARK: - Config and data

struct PetConfig: Decodable {
    let node: String
    let cli: String
    let dshHome: String?
    /// Ignored (older configs): the pet uses the board's refresh interval from settings.json.
    let refreshMinutes: Double?
    let openAppPath: String?
    /// Optional image (e.g. an app icon) whose dark silhouette becomes the pet; recolored per mood.
    let iconPath: String?
    /// Optional full-color image per mood ("happy", "alarm", "watching", "excited", "confused"); takes precedence over iconPath.
    let moodImages: [String: String]?
}

/// The Workboard settings the pet follows. The decoder ignores credential fields; tokens are never used or logged.
struct BoardSettings: Decodable {
    var showJira = true
    var showJiraSupport = true
    var showJiraAssigned = true
    var showJiraMentions = true
    var showPullRequests = true
    var prShowFailureReasons = true
    var badgeFailingPrs = true
    var badgeMentions = true
    var autoRefresh = true
    var refreshMinutes: Double = 5
    var petVisible = true
    var petBubbleFailures = true
    var petBubbleBuilds = true
    var petBubbleReleases = true
    var petBubbleMentions = true
    var petBubbleAssignments = true
    var language = "en"

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Key.self)
        func flag(_ key: Key, _ fallback: Bool) -> Bool { (try? c.decodeIfPresent(Bool.self, forKey: key)).flatMap { $0 } ?? fallback }
        showJira = flag(.showJira, true)
        showJiraSupport = flag(.showJiraSupport, true)
        showJiraAssigned = flag(.showJiraAssigned, true)
        showJiraMentions = flag(.showJiraMentions, true)
        showPullRequests = flag(.showPullRequests, true)
        prShowFailureReasons = flag(.prShowFailureReasons, true)
        badgeFailingPrs = flag(.badgeFailingPrs, true)
        badgeMentions = flag(.badgeMentions, true)
        autoRefresh = flag(.autoRefresh, true)
        petVisible = flag(.petVisible, true)
        petBubbleFailures = flag(.petBubbleFailures, true)
        petBubbleBuilds = flag(.petBubbleBuilds, true)
        petBubbleReleases = flag(.petBubbleReleases, true)
        petBubbleMentions = flag(.petBubbleMentions, true)
        petBubbleAssignments = flag(.petBubbleAssignments, true)
        language = (try? c.decodeIfPresent(String.self, forKey: .language)).flatMap { $0 } == "zh" ? "zh" : "en"
        refreshMinutes = min(120, max(1, (try? c.decodeIfPresent(Double.self, forKey: .refreshMinutes)).flatMap { $0 } ?? 5))
    }

    enum Key: String, CodingKey {
        case showJira, showJiraSupport, showJiraAssigned, showJiraMentions, showPullRequests, prShowFailureReasons
        case badgeFailingPrs, badgeMentions, autoRefresh, refreshMinutes
        case petVisible, petBubbleFailures, petBubbleBuilds, petBubbleReleases, petBubbleMentions, petBubbleAssignments, language
    }
}

struct Snapshot: Decodable {
    let generatedAt: String?
    let jira: JiraPart?
    let github: GithubPart?
    let fatal: String?
}

struct JiraPart: Decodable {
    let ok: Bool
    /// false when Jira is hidden in the Workboard settings (not fetched); missing in older plugin builds.
    let enabled: Bool?
    let error: String?
    let items: [Issue]
    let mentions: [Mention]
    let sections: JiraSections?
}

struct JiraSections: Decodable {
    let support: Bool
    let assigned: Bool
    let mentions: Bool
}

struct Issue: Decodable {
    let key: String
    let url: String
    let summary: String
    let status: String
    let statusCategory: String
    let bucket: String
    let reporter: String?
    let updated: String?
}

struct Mention: Decodable {
    let id: String
    let issueKey: String
    let issueSummary: String
    let commentUrl: String
    let author: String
    let created: String
    let excerpt: String
}

struct GithubPart: Decodable {
    let ok: Bool
    /// false when pull requests are hidden in the Workboard settings (not fetched).
    let enabled: Bool?
    let error: String?
    let jenkinsLabel: String?
    let items: [PullRequest]
}

struct PullRequest: Decodable {
    let id: String
    let repo: String
    let number: Int
    let title: String
    let url: String
    let overall: String
    let ciState: String
    let jenkins: [Build]
    let failures: [Failure]
}

struct Build: Decodable {
    let name: String
    let state: String
    let url: String?
}

struct Failure: Decodable {
    let source: String
    let summary: String
    let url: String?
}

/// The release worker persists this separately from the board snapshot so the pet can announce terminal/manual events.
struct ReleaseApprovalFile: Decodable {
    let records: [ReleaseRecord]
}

struct ReleaseRecord: Decodable {
    let runId: Int
    let repo: String
    let prNumber: Int
    let version: String
    let url: String
    let status: String
    let conclusion: String?
    let approvals: [String]
    let cannotApprove: [String]
    let completedAt: String?
}

enum Mood {
    case loading, happy, alarm, watching, excited, confused
}

private let isoFormatter: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
}()

func parseDate(_ value: String) -> Date? {
    if let d = isoFormatter.date(from: value) { return d }
    return ISO8601DateFormatter().date(from: value)
}

private let stampFormatter: DateFormatter = {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd HH:mm"
    return f
}()

/// " · YYYY-MM-DD HH:mm" in local time, or "" when the timestamp is missing or unparsable.
func stampSuffix(_ value: String?) -> String {
    guard let value, let date = parseDate(value) else { return "" }
    return " · " + stampFormatter.string(from: date)
}

/// Append one line to ~/Library/Logs/WorkboardPet.log (kept under ~200 KB).
func petLog(_ message: String) {
    let path = (NSHomeDirectory() as NSString).appendingPathComponent("Library/Logs/WorkboardPet.log")
    let line = "[\(ISO8601DateFormatter().string(from: Date()))] \(message)\n"
    if let attrs = try? FileManager.default.attributesOfItem(atPath: path), (attrs[.size] as? Int ?? 0) > 200_000 {
        try? FileManager.default.removeItem(atPath: path)
    }
    if !FileManager.default.fileExists(atPath: path) {
        _ = FileManager.default.createFile(atPath: path, contents: nil, attributes: [.posixPermissions: 0o600])
    }
    try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: path)
    if let handle = FileHandle(forWritingAtPath: path) {
        handle.seekToEndOfFile()
        handle.write(Data(line.utf8))
        try? handle.close()
    }
}

func clip(_ text: String, _ max: Int) -> String {
    let flat = text.replacingOccurrences(of: "\n", with: " ")
    return flat.count > max ? String(flat.prefix(max - 1)) + "…" : flat
}

// MARK: - Language (follows the DSH language, mirrored into settings.json by the board)

/// "zh" or "en"; updated from the Workboard settings.
var petLanguage = "en"

private let strings: [String: (en: String, zh: String)] = [
    "justNow": ("just now", "刚刚"),
    "minutesAgo": ("{n}m ago", "{n} 分钟前"),
    "hoursAgo": ("{n}h ago", "{n} 小时前"),
    "daysAgo": ("{n}d ago", "{n} 天前"),
    "app": ("Workboard", "工作看板"),
    "buildFailed": ("{name} failed", "{name} 失败"),
    "checksFailed": ("checks failed", "检查失败"),
    "buildPassed": ("{name} passed ✓", "{name} 通过 ✓"),
    "releasePassed": ("{name} {version} released ✓", "{name} {version} 生产发布完成 ✓"),
    "releaseFailed": ("{name} {version} release failed", "{name} {version} 生产发布失败"),
    "releaseApproval": ("{name} {version} needs approval", "{name} {version} 等待人工审批"),
    "allGreen": ("All checks green", "全部检查通过"),
    "mentionedYou": ("{name} mentioned you", "{name} 提及了你"),
    "newSupport": ("New support ticket", "新的支持工单"),
    "newAssignment": ("New assignment", "新的分配"),
    "from": (" from {name}", "，来自 {name}"),
    "summary": ("{app} · {failing} failing PR(s) ({unread} unread) · {issues} new issue(s) · {mentions} new mention(s) · updated {time}",
                "{app} · {failing} 个 PR 失败（{unread} 个未读）· {issues} 个新 issue · {mentions} 条新提及 · 更新于 {time}"),
    "refreshing": ("{app} · refreshing…", "{app} · 刷新中…"),
    "updated": ("{app} · updated {time}", "{app} · 更新于 {time}"),
    "failingPrs": ("Failing PRs ({n})", "失败的 PR（{n}）"),
    "allGreenItem": ("All green", "全部通过"),
    "read": ("  (read)", "  （已读）"),
    "myPrs": ("My PRs ({n})", "我的 PR（{n}）"),
    "assignedToMe": ("Assigned to me ({n} new)", "分配给我的（{n} 个新）"),
    "nothingOpen": ("Nothing open", "没有未完成的"),
    "support": ("Support · ", "支持 · "),
    "mentions": ("Mentions ({n} new)", "提及我的（{n} 条新）"),
    "noMentions": ("No recent mentions", "最近没有人提及你"),
    "new": ("NEW", "新"),
    "on": ("on", "在"),
    "markRead": ("Mark all as read", "全部标为已读"),
    "refreshNow": ("Refresh now", "立即刷新"),
    "openDsh": ("Open DSH", "打开 DSH"),
    "quit": ("Quit Workboard Pet", "退出工作看板宠物"),
]

/// Localized string with `{name}` placeholders.
func L(_ key: String, _ params: [String: Any] = [:]) -> String {
    guard let entry = strings[key] else { return key }
    var text = petLanguage == "zh" ? entry.zh : entry.en
    for (name, value) in params { text = text.replacingOccurrences(of: "{\(name)}", with: "\(value)") }
    return text
}

func relative(_ date: Date?) -> String {
    guard let date else { return "-" }
    let s = Int(Date().timeIntervalSince(date))
    if s < 60 { return L("justNow") }
    if s < 3600 { return L("minutesAgo", ["n": s / 60]) }
    if s < 86400 { return L("hoursAgo", ["n": s / 3600]) }
    return L("daysAgo", ["n": s / 86400])
}

// MARK: - State

final class PetState {
    private let defaults = UserDefaults.standard
    var snapshot: Snapshot?
    var lastError: String?
    var lastRefresh: Date?
    var refreshing = false

    var seenIssueKeys: Set<String> {
        get { Set(defaults.stringArray(forKey: "seenIssueKeys") ?? []) }
        set { defaults.set(Array(newValue), forKey: "seenIssueKeys") }
    }
    var mentionsSeenAt: Date {
        get { Date(timeIntervalSince1970: defaults.double(forKey: "mentionsSeenAt")) }
        set { defaults.set(newValue.timeIntervalSince1970, forKey: "mentionsSeenAt") }
    }
    /// Failure signatures already announced with a bubble.
    var knownFailing: Set<String> {
        get { Set(defaults.stringArray(forKey: "knownFailing") ?? []) }
        set { defaults.set(Array(newValue), forKey: "knownFailing") }
    }
    /// Jenkins build runs already seen passing (prId|build|url); a new key means a new run passed.
    var knownPassed: Set<String> {
        get { Set(defaults.stringArray(forKey: "knownPassed") ?? []) }
        set { defaults.set(Array(newValue), forKey: "knownPassed") }
    }
    var passedInitialized: Bool {
        get { defaults.bool(forKey: "passedInitialized") }
        set { defaults.set(newValue, forKey: "passedInitialized") }
    }
    /// Production release terminal/manual event keys already observed by the pet.
    var knownReleaseEvents: Set<String> {
        get { Set(defaults.stringArray(forKey: "knownReleaseEvents") ?? []) }
        set { defaults.set(Array(newValue), forKey: "knownReleaseEvents") }
    }
    var releasesInitialized: Bool {
        get { defaults.bool(forKey: "releasesInitialized") }
        set { defaults.set(newValue, forKey: "releasesInitialized") }
    }
    /// Failure signatures acknowledged with "Mark all as read".
    var acknowledgedFailing: Set<String> {
        get { Set(defaults.stringArray(forKey: "acknowledgedFailing") ?? []) }
        set { defaults.set(Array(newValue), forKey: "acknowledgedFailing") }
    }

    /// A PR's failure identity: the PR plus what is failing. A new kind of failure on the same PR is "new" again.
    func signature(_ pr: PullRequest) -> String {
        let builds = pr.jenkins.filter { $0.state == "failure" || $0.state == "error" }.map(\.name).sorted()
        let reasons = pr.failures.map { "\($0.source):\($0.summary)" }.sorted()
        return ([pr.id, pr.ciState] + builds + reasons).joined(separator: "|")
    }
    var initialized: Bool {
        get { defaults.bool(forKey: "initialized") }
        set { defaults.set(newValue, forKey: "initialized") }
    }

    /// The board settings; applied right away, even before the data is fetched again with them.
    var board = BoardSettings()

    /// Whether each part of the board is shown (and therefore fetched) by the Workboard settings.
    var showsPRs: Bool { board.showPullRequests && snapshot?.github?.enabled != false }
    var showsSupport: Bool { board.showJira && board.showJiraSupport && snapshot?.jira?.enabled != false && snapshot?.jira?.sections?.support != false }
    var showsAssigned: Bool { board.showJira && board.showJiraAssigned && snapshot?.jira?.enabled != false && snapshot?.jira?.sections?.assigned != false }
    var showsIssues: Bool { showsSupport || showsAssigned }
    var showsMentions: Bool { board.showJira && board.showJiraMentions && snapshot?.jira?.enabled != false && snapshot?.jira?.sections?.mentions != false }

    var failingPRs: [PullRequest] { showsPRs ? snapshot?.github?.items.filter { $0.overall == "failure" } ?? [] : [] }
    /// Preview only: treat every current failure as acknowledged without touching the stored state.
    var previewAcknowledged = false
    var unacknowledgedFailing: [PullRequest] {
        if previewAcknowledged { return [] }
        let acknowledged = acknowledgedFailing
        return failingPRs.filter { !acknowledged.contains(signature($0)) }
    }
    var openIssues: [Issue] {
        (snapshot?.jira?.items ?? []).filter { issue in
            issue.statusCategory != "done" && (issue.bucket == "support" ? showsSupport : showsAssigned)
        }
    }
    var newIssues: [Issue] { openIssues.filter { !seenIssueKeys.contains($0.key) } }
    var mentions: [Mention] { showsMentions ? snapshot?.jira?.mentions ?? [] : [] }
    var newMentions: [Mention] { mentions.filter { (parseDate($0.created) ?? .distantPast) > mentionsSeenAt } }

    var sourceError: String? {
        if let fatal = snapshot?.fatal { return fatal }
        if let lastError { return lastError }
        var parts: [String] = []
        if let jira = snapshot?.jira, !jira.ok { parts.append("Jira: \(jira.error ?? "failed")") }
        if let gh = snapshot?.github, !gh.ok { parts.append("GitHub: \(gh.error ?? "failed")") }
        return parts.isEmpty ? nil : parts.joined(separator: "\n")
    }

    var mood: Mood {
        if snapshot == nil { return lastError == nil ? .loading : .confused }
        if !unacknowledgedFailing.isEmpty { return .alarm }
        if !newIssues.isEmpty || !newMentions.isEmpty { return .excited }
        if sourceError != nil { return .confused }
        return failingPRs.isEmpty ? .happy : .watching
    }

    /// Marks new issues and mentions as read and acknowledges the current PR failures.
    func markAllRead() {
        seenIssueKeys = seenIssueKeys.union(openIssues.map(\.key))
        mentionsSeenAt = Date()
        // Add instead of replace: during a failed GitHub fetch failingPRs is empty, and replacing would
        // forget earlier acknowledgements. Gone failures are pruned in announce() after a good fetch.
        acknowledgedFailing = acknowledgedFailing.union(failingPRs.map(signature))
    }

    /// The first successful load marks everything as seen except mentions from the last 24 hours.
    func initializeIfNeeded() {
        guard !initialized, snapshot?.jira?.ok == true else { return }
        seenIssueKeys = Set(openIssues.map(\.key))
        mentionsSeenAt = Date().addingTimeInterval(-86_400)
        initialized = true
    }
}

// MARK: - Pet view

// MARK: - Icon-based pet

/// Turns an icon (dark figure on a light background) into a recolorable silhouette:
/// light pixels connected to the border become transparent, enclosed light areas (eyes, belly) stay white,
/// dark pixels take the mood color. Rendered images are cached per mood.
final class SilhouetteArt {
    private let width: Int
    private let height: Int
    /// Per pixel: -1 transparent, otherwise 0...1 lightness (0 = figure, 1 = enclosed white).
    private let lightness: [Float]
    private var cache: [String: NSImage] = [:]
    let aspect: CGFloat

    init?(path: String, size: Int = 256) {
        guard let source = NSImage(contentsOfFile: path),
              let cg = source.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        let n = size
        var pixels = [UInt8](repeating: 0, count: n * n * 4)
        guard let ctx = CGContext(data: &pixels, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: n, height: n))

        func lum(_ i: Int) -> Float {
            let a = Float(pixels[i * 4 + 3])
            if a < 10 { return 1 }
            // Un-premultiply, then luminance in 0...1.
            let r = Float(pixels[i * 4]) / a, g = Float(pixels[i * 4 + 1]) / a, b = Float(pixels[i * 4 + 2]) / a
            return 0.299 * r + 0.587 * g + 0.114 * b
        }
        var lums = [Float](repeating: 1, count: n * n)
        for i in 0..<(n * n) { lums[i] = lum(i) }

        // Flood fill the background from the border through light pixels.
        var background = [Bool](repeating: false, count: n * n)
        var stack: [Int] = []
        for x in 0..<n { stack.append(x); stack.append((n - 1) * n + x) }
        for y in 0..<n { stack.append(y * n); stack.append(y * n + n - 1) }
        while let i = stack.popLast() {
            if background[i] || lums[i] < 0.72 { continue }
            background[i] = true
            let x = i % n, y = i / n
            if x > 0 { stack.append(i - 1) }
            if x < n - 1 { stack.append(i + 1) }
            if y > 0 { stack.append(i - n) }
            if y < n - 1 { stack.append(i + n) }
        }

        // Crop to the dark figure only (soft icon shadows and frame edges stay outside).
        var minX = n, minY = n, maxX = -1, maxY = -1
        for i in 0..<(n * n) where !background[i] && lums[i] < 0.5 {
            let x = i % n, y = i / n
            minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
        }
        guard maxX > minX, maxY > minY else { return nil }
        width = maxX - minX + 1
        height = maxY - minY + 1
        aspect = CGFloat(width) / CGFloat(height)
        var out = [Float](repeating: -1, count: width * height)
        let dark: Float = 0.25, light: Float = 0.9
        for y in 0..<height {
            for x in 0..<width {
                let i = (minY + y) * n + (minX + x)
                if background[i] { continue }
                // Light pixels touching the crop edge belong to the frame, not to the figure.
                if lums[i] >= 0.5 && (x == 0 || y == 0 || x == width - 1 || y == height - 1) { continue }
                out[y * width + x] = max(0, min(1, (lums[i] - dark) / (light - dark)))
            }
        }
        lightness = out
    }

    func image(color: NSColor, key: String) -> NSImage {
        if let cached = cache[key] { return cached }
        let c = color.usingColorSpace(.sRGB) ?? color
        let cr = Float(c.redComponent), cg = Float(c.greenComponent), cb = Float(c.blueComponent)
        var data = [UInt8](repeating: 0, count: width * height * 4)
        for i in 0..<(width * height) {
            let t = lightness[i]
            if t < 0 { continue }
            data[i * 4] = UInt8(255 * (cr + (1 - cr) * t))
            data[i * 4 + 1] = UInt8(255 * (cg + (1 - cg) * t))
            data[i * 4 + 2] = UInt8(255 * (cb + (1 - cb) * t))
            data[i * 4 + 3] = 255
        }
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8,
                                   samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                                   bytesPerRow: width * 4, bitsPerPixel: 32)!
        data.withUnsafeBytes { raw in
            rep.bitmapData!.update(from: raw.bindMemory(to: UInt8.self).baseAddress!, count: data.count)
        }
        let image = NSImage(size: NSSize(width: width, height: height))
        image.addRepresentation(rep)
        cache[key] = image
        return image
    }
}

/// Set from the config when an icon is available; otherwise the drawn cat is used.
var silhouette: SilhouetteArt?

/// Full-color sticker per mood. A light, unsaturated background connected to the image border is removed,
/// and the result is cropped to its content.
final class StickerArt {
    private var images: [String: NSImage] = [:]

    init?(paths: [String: String]) {
        for (mood, path) in paths {
            if let image = Self.load(path) { images[mood] = image }
        }
        if images.isEmpty { return nil }
    }

    func image(for mood: Mood) -> NSImage? {
        let key: String
        switch mood {
        case .happy, .loading: key = "happy"
        case .alarm: key = "alarm"
        case .watching: key = "watching"
        case .excited: key = "excited"
        case .confused: key = "confused"
        }
        return images[key] ?? images["happy"] ?? images.values.first
    }

    private static func load(_ path: String, maxSide: Int = 320) -> NSImage? {
        guard let source = NSImage(contentsOfFile: path),
              let cg = source.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        let scale = min(1, CGFloat(maxSide) / CGFloat(max(cg.width, cg.height)))
        let w = max(1, Int(CGFloat(cg.width) * scale)), h = max(1, Int(CGFloat(cg.height) * scale))
        var px = [UInt8](repeating: 0, count: w * h * 4)
        guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))

        // Background = near-white / light-gray pixels reachable from the border.
        func isBackground(_ i: Int) -> Bool {
            let a = Int(px[i * 4 + 3])
            if a < 16 { return true }
            let r = Int(px[i * 4]), g = Int(px[i * 4 + 1]), b = Int(px[i * 4 + 2])
            return min(r, g, b) > 218 * a / 255 && max(r, g, b) - min(r, g, b) < 16
        }
        var bg = [Bool](repeating: false, count: w * h)
        var stack: [Int] = []
        for x in 0..<w { stack.append(x); stack.append((h - 1) * w + x) }
        for y in 0..<h { stack.append(y * w); stack.append(y * w + w - 1) }
        while let i = stack.popLast() {
            if bg[i] || !isBackground(i) { continue }
            bg[i] = true
            let x = i % w, y = i / w
            if x > 0 { stack.append(i - 1) }
            if x < w - 1 { stack.append(i + 1) }
            if y > 0 { stack.append(i - w) }
            if y < h - 1 { stack.append(i + w) }
        }
        var minX = w, minY = h, maxX = -1, maxY = -1
        for i in 0..<(w * h) {
            if bg[i] {
                px[i * 4] = 0; px[i * 4 + 1] = 0; px[i * 4 + 2] = 0; px[i * 4 + 3] = 0
                continue
            }
            let x = i % w, y = i / w
            // Soften the cut edge: pixels next to removed background get half opacity when they are light.
            let nearBg = (x > 0 && bg[i - 1]) || (x < w - 1 && bg[i + 1]) || (y > 0 && bg[i - w]) || (y < h - 1 && bg[i + w])
            if nearBg && Int(px[i * 4]) + Int(px[i * 4 + 1]) + Int(px[i * 4 + 2]) > 600 {
                for c in 0..<4 { px[i * 4 + c] = px[i * 4 + c] / 2 }
            }
            minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y)
        }
        guard maxX > minX, maxY > minY else { return nil }
        guard let cut = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?.makeImage(),
              // CGImage rows start at the top; the scan above used the same row order.
              let cropped = cut.cropping(to: CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)) else { return nil }
        return NSImage(cgImage: cropped, size: NSSize(width: cropped.width, height: cropped.height))
    }
}

var stickers: StickerArt?

final class PetView: NSView {
    var state: PetState
    var onClick: (() -> Void)?
    var onMoved: (() -> Void)?
    private var phase: CGFloat = 0
    private var blinkUntil: TimeInterval = 0
    private var nextBlink: TimeInterval = Date().timeIntervalSince1970 + 3
    private var dragStart: NSPoint?
    private var windowStart: NSPoint?
    private var dragged = false

    init(frame: NSRect, state: PetState) {
        self.state = state
        super.init(frame: frame)
    }

    required init?(coder: NSCoder) { fatalError("not supported") }

    override var isFlipped: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    func tick() {
        phase += 0.12
        let now = Date().timeIntervalSince1970
        if now > nextBlink {
            blinkUntil = now + 0.14
            nextBlink = now + Double.random(in: 2.5...5.5)
        }
        needsDisplay = true
    }

    // Drag to move, click to open the menu.
    override func mouseDown(with event: NSEvent) {
        dragStart = NSEvent.mouseLocation
        windowStart = window?.frame.origin
        dragged = false
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = dragStart, let origin = windowStart, let window else { return }
        let now = NSEvent.mouseLocation
        let dx = now.x - start.x, dy = now.y - start.y
        if abs(dx) + abs(dy) > 3 { dragged = true }
        window.setFrameOrigin(NSPoint(x: origin.x + dx, y: origin.y + dy))
        onMoved?()
    }

    override func mouseUp(with event: NSEvent) {
        if dragged {
            if let origin = window?.frame.origin {
                UserDefaults.standard.set([origin.x, origin.y], forKey: "origin")
            }
        } else {
            onClick?()
        }
        dragStart = nil
    }

    override func rightMouseDown(with event: NSEvent) { onClick?() }

    private func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> NSColor {
        NSColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255,
                blue: CGFloat(hex & 0xff) / 255, alpha: alpha)
    }

    private func badge(_ text: String, fill: NSColor, at point: NSPoint, alignRight: Bool = false) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 11, weight: .bold),
            .foregroundColor: NSColor.white,
        ]
        let size = (text as NSString).size(withAttributes: attrs)
        let w = max(20, size.width + 12), h: CGFloat = 18
        let x = alignRight ? point.x - w : point.x
        let rect = NSRect(x: x, y: point.y, width: w, height: h)
        let path = NSBezierPath(roundedRect: rect, xRadius: h / 2, yRadius: h / 2)
        fill.setFill()
        path.fill()
        NSColor.white.withAlphaComponent(0.9).setStroke()
        path.lineWidth = 1.5
        path.stroke()
        (text as NSString).draw(at: NSPoint(x: x + (w - size.width) / 2, y: point.y + (h - size.height) / 2), withAttributes: attrs)
    }

    private func drawSticker(_ image: NSImage, mood: Mood, cx: CGFloat, baseY: CGFloat) {
        let maxW = bounds.width - 8, maxH = bounds.height - 30
        let k = min(maxW / image.size.width, maxH / image.size.height)
        let w = image.size.width * k, h = image.size.height * k
        let jump = mood == .excited ? abs(sin(phase * 1.6)) * 6 : 0
        let tilt = (mood == .alarm ? sin(phase * 7) * 2.5 : sin(phase * 0.8) * 2.5) * .pi / 180
        NSGraphicsContext.saveGraphicsState()
        let transform = NSAffineTransform()
        transform.translateX(by: cx, yBy: baseY + h / 2 + jump)
        transform.rotate(byRadians: tilt)
        transform.concat()
        image.draw(in: NSRect(x: -w / 2, y: -h / 2, width: w, height: h), from: .zero, operation: .sourceOver,
                   fraction: mood == .loading ? 0.55 : 1)
        NSGraphicsContext.restoreGraphicsState()
    }

    private func drawSilhouette(_ art: SilhouetteArt, mood: Mood, cx: CGFloat, baseY: CGFloat) {
        let tint: NSColor
        switch mood {
        case .happy: tint = color(0x4D6BFE)      // calm blue
        case .excited: tint = color(0x2F9BFF)    // bright blue, jumping
        case .alarm: tint = color(0xE5484D)
        case .watching: tint = color(0xE0962E)
        case .confused, .loading: tint = color(0x8C96A5)
        }
        let image = art.image(color: tint, key: "\(mood)")
        let maxW: CGFloat = 92, maxH: CGFloat = 70
        var w = maxW, h = maxW / art.aspect
        if h > maxH { h = maxH; w = maxH * art.aspect }
        let jump = mood == .excited ? abs(sin(phase * 1.6)) * 7 : 0
        let tilt = (mood == .alarm ? sin(phase * 7) * 3 : sin(phase * 0.8) * 4) * .pi / 180
        NSGraphicsContext.saveGraphicsState()
        let transform = NSAffineTransform()
        transform.translateX(by: cx, yBy: baseY + h / 2 + jump)
        transform.rotate(byRadians: tilt)
        transform.concat()
        image.draw(in: NSRect(x: -w / 2, y: -h / 2, width: w, height: h), from: .zero, operation: .sourceOver,
                   fraction: mood == .loading ? 0.55 : 1)
        NSGraphicsContext.restoreGraphicsState()

        // Status marks sit above the middle of the figure, clear of the tail and the badges.
        let headX = cx - 10, headY = baseY + h - 6 + jump
        switch mood {
        case .alarm:
            let drop = NSBezierPath(ovalIn: NSRect(x: headX + 6, y: headY - CGFloat(Int(phase * 3) % 6), width: 7, height: 10))
            color(0x8EC5FF).setFill()
            drop.fill()
        case .excited:
            let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 15, weight: .heavy), .foregroundColor: color(0xF5B700)]
            let twinkle = sin(phase * 2) > 0 ? "✦" : "✧"
            (twinkle as NSString).draw(at: NSPoint(x: cx - w / 2 - 4, y: baseY + h * 0.55 + jump), withAttributes: attrs)
        case .confused:
            let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 18, weight: .heavy), .foregroundColor: color(0x6B7280)]
            ("?" as NSString).draw(at: NSPoint(x: headX + 6, y: headY - 2), withAttributes: attrs)
        case .watching:
            let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 13, weight: .heavy), .foregroundColor: color(0xB7791F)]
            ("…" as NSString).draw(at: NSPoint(x: headX + 6, y: headY), withAttributes: attrs)
        default:
            break
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        let mood = state.mood
        let now = Date().timeIntervalSince1970
        let bob = (mood == .alarm ? sin(phase * 2.2) * 1.5 : sin(phase) * 2.5)
        let shake = mood == .alarm ? sin(phase * 7) * 1.2 : 0

        let body: NSColor
        switch mood {
        case .happy: body = color(0x34C77B)
        case .alarm: body = color(0xF2555A)
        case .watching: body = color(0xE6A23C)
        case .excited: body = color(0x4C8DF6)
        case .confused, .loading: body = color(0x9AA3AE)
        }

        let cx = bounds.midX + shake
        let baseY: CGFloat = 12 + bob
        let bodyRect = NSRect(x: cx - 34, y: baseY, width: 68, height: 56)

        // Ground shadow.
        color(0x000000, 0.18).setFill()
        NSBezierPath(ovalIn: NSRect(x: bounds.midX - 26, y: 4, width: 52, height: 9 - bob * 0.4)).fill()

        if let set = stickers, let image = set.image(for: mood) {
            drawSticker(image, mood: mood, cx: cx, baseY: baseY)
        } else if let art = silhouette {
            drawSilhouette(art, mood: mood, cx: cx, baseY: baseY)
        } else {
        // Ears.
        body.setFill()
        for side: CGFloat in [-1, 1] {
            let ear = NSBezierPath()
            let ex = cx + side * 20
            ear.move(to: NSPoint(x: ex - 10, y: baseY + 44))
            ear.line(to: NSPoint(x: ex + side * 4, y: baseY + 66))
            ear.line(to: NSPoint(x: ex + 10, y: baseY + 44))
            ear.close()
            ear.fill()
        }

        // Body.
        let bodyPath = NSBezierPath(roundedRect: bodyRect, xRadius: 30, yRadius: 26)
        body.setFill()
        bodyPath.fill()
        color(0xFFFFFF, 0.18).setFill()
        NSBezierPath(ovalIn: NSRect(x: cx - 22, y: baseY + 34, width: 22, height: 12)).fill()

        // Waving arm when excited.
        if mood == .excited {
            let wave = sin(phase * 3) * 10
            let arm = NSBezierPath()
            arm.lineWidth = 7
            arm.lineCapStyle = .round
            arm.move(to: NSPoint(x: cx + 28, y: baseY + 26))
            arm.line(to: NSPoint(x: cx + 44 + wave * 0.3, y: baseY + 46 + abs(wave) * 0.4))
            body.setStroke()
            arm.stroke()
        }

        // Eyes.
        let eyeY = baseY + 30
        let blinking = now < blinkUntil || mood == .loading
        for side: CGFloat in [-1, 1] {
            let ex = cx + side * 13
            if blinking {
                let lid = NSBezierPath()
                lid.lineWidth = 2.5
                lid.lineCapStyle = .round
                lid.move(to: NSPoint(x: ex - 6, y: eyeY))
                lid.line(to: NSPoint(x: ex + 6, y: eyeY))
                color(0x1F2329).setStroke()
                lid.stroke()
            } else {
                NSColor.white.setFill()
                NSBezierPath(ovalIn: NSRect(x: ex - 7, y: eyeY - 7, width: 14, height: 15)).fill()
                color(0x1F2329).setFill()
                let look: CGFloat = mood == .alarm ? -1.5 : 1
                NSBezierPath(ovalIn: NSRect(x: ex - 3.5 + look, y: eyeY - 4, width: 7.5, height: 8)).fill()
                NSColor.white.setFill()
                NSBezierPath(ovalIn: NSRect(x: ex - 1 + look, y: eyeY + 0.5, width: 2.5, height: 2.5)).fill()
            }
            if mood == .alarm {
                let brow = NSBezierPath()
                brow.lineWidth = 2.2
                brow.lineCapStyle = .round
                brow.move(to: NSPoint(x: ex - 7, y: eyeY + 11 - side * 2.5))
                brow.line(to: NSPoint(x: ex + 7, y: eyeY + 11 + side * 2.5))
                color(0x1F2329).setStroke()
                brow.stroke()
            }
        }

        // Cheeks.
        color(0xFF8FA3, mood == .happy || mood == .excited ? 0.75 : 0.35).setFill()
        NSBezierPath(ovalIn: NSRect(x: cx - 28, y: eyeY - 14, width: 10, height: 6)).fill()
        NSBezierPath(ovalIn: NSRect(x: cx + 18, y: eyeY - 14, width: 10, height: 6)).fill()

        // Mouth.
        let mouth = NSBezierPath()
        mouth.lineWidth = 2.4
        mouth.lineCapStyle = .round
        let my = eyeY - 13
        switch mood {
        case .happy:
            mouth.appendArc(withCenter: NSPoint(x: cx, y: my + 5), radius: 6, startAngle: 200, endAngle: 340)
        case .alarm:
            mouth.appendArc(withCenter: NSPoint(x: cx, y: my - 4), radius: 6, startAngle: 30, endAngle: 150)
        case .watching:
            mouth.move(to: NSPoint(x: cx - 5, y: my + 1))
            mouth.line(to: NSPoint(x: cx + 5, y: my + 1))
        case .excited:
            color(0x1F2329).setFill()
            NSBezierPath(ovalIn: NSRect(x: cx - 4, y: my - 4, width: 8, height: 8)).fill()
        case .confused, .loading:
            mouth.move(to: NSPoint(x: cx - 5, y: my))
            mouth.line(to: NSPoint(x: cx + 5, y: my + 1.5))
        }
        color(0x1F2329).setStroke()
        mouth.stroke()

        // Sweat drop / question mark.
        if mood == .alarm {
            let drop = NSBezierPath(ovalIn: NSRect(x: cx + 26, y: baseY + 40 - CGFloat(Int(phase * 3) % 6), width: 6, height: 9))
            color(0x8EC5FF).setFill()
            drop.fill()
        }
        if mood == .confused {
            let attrs: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 18, weight: .heavy), .foregroundColor: color(0x6B7280)]
            ("?" as NSString).draw(at: NSPoint(x: cx + 26, y: baseY + 52), withAttributes: attrs)
        }
        }

        // Badges.
        let failing = state.failingPRs.count
        let newIssues = state.newIssues.count
        let newMentions = state.newMentions.count
        let top = bounds.maxY - 20
        if failing > 0 && state.board.badgeFailingPrs {
            let fresh = !state.unacknowledgedFailing.isEmpty
            badge("PR \(failing)", fill: fresh ? color(0xE5484D) : color(0x8C96A5), at: NSPoint(x: 2, y: top))
        }
        var rightX = bounds.maxX - 2
        if newMentions > 0 && state.board.badgeMentions {
            badge("@\(newMentions)", fill: color(0x3B6EF6), at: NSPoint(x: rightX, y: top), alignRight: true)
            rightX -= 34
        }
        if newIssues > 0 { badge("+\(newIssues)", fill: color(0xD4880F), at: NSPoint(x: rightX, y: top), alignRight: true) }
    }
}

// MARK: - Speech bubble

final class BubbleView: NSView {
    var text = "" { didSet { needsDisplay = true } }
    var tint = NSColor.systemBlue
    var onClick: (() -> Void)?

    override func mouseUp(with event: NSEvent) { onClick?() }

    static let font = NSFont.systemFont(ofSize: 12, weight: .medium)
    static let padX: CGFloat = 12, padY: CGFloat = 8, tailHeight: CGFloat = 8

    /// Full view size: text block + padding + border + tail.
    static func size(for text: String) -> NSSize {
        let rect = (text as NSString).boundingRect(with: NSSize(width: 220, height: 400), options: [.usesLineFragmentOrigin],
                                                   attributes: [.font: font])
        return NSSize(width: ceil(rect.width) + padX * 2 + 6, height: ceil(rect.height) + padY * 2 + tailHeight + 4)
    }

    override func draw(_ dirtyRect: NSRect) {
        let box = NSRect(x: 1, y: Self.tailHeight + 1, width: bounds.width - 2, height: bounds.height - Self.tailHeight - 2)
        let path = NSBezierPath(roundedRect: box, xRadius: 10, yRadius: 10)
        let tail = NSBezierPath()
        tail.move(to: NSPoint(x: box.midX - 7, y: box.minY + 1))
        tail.line(to: NSPoint(x: box.midX, y: box.minY - Self.tailHeight + 1))
        tail.line(to: NSPoint(x: box.midX + 7, y: box.minY + 1))
        tail.close()
        NSColor.windowBackgroundColor.withAlphaComponent(0.97).setFill()
        path.fill()
        tail.fill()
        tint.withAlphaComponent(0.85).setStroke()
        path.lineWidth = 1.5
        path.stroke()
        let attrs: [NSAttributedString.Key: Any] = [.font: Self.font, .foregroundColor: NSColor.labelColor]
        let textRect = box.insetBy(dx: Self.padX, dy: Self.padY)
        (text as NSString).draw(with: textRect.insetBy(dx: -2, dy: 0), options: [.usesLineFragmentOrigin], attributes: attrs)
    }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate {
    let state = PetState()
    var config: PetConfig?
    var petWindow: NSPanel!
    var petView: PetView!
    var bubbleWindow: NSPanel!
    var bubbleView: BubbleView!
    var bubbleTimer: Timer?
    var refreshTimer: Timer?
    var releaseBubbleQueue: [(record: ReleaseRecord, key: String)] = []
    var releaseQueueTimer: Timer?
    var lastBubbleKey = ""

    static let configPath = (NSHomeDirectory() as NSString).appendingPathComponent(".config/workboard-pet/config.json")

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Only one pet at a time.
        let me = Bundle.main.bundleIdentifier ?? ""
        if !me.isEmpty, NSRunningApplication.runningApplications(withBundleIdentifier: me).count > 1 {
            NSApp.terminate(nil)
            return
        }
        loadConfig()
        petLog("started (window origin will be restored if it is on a connected screen)")
        if let images = config?.moodImages { stickers = StickerArt(paths: images) }
        if stickers == nil, let path = config?.iconPath { silhouette = SilhouetteArt(path: path) }
        buildWindows()
        Timer.scheduledTimer(withTimeInterval: 1.0 / 20.0, repeats: true) { [weak self] _ in self?.petView.tick() }
        // Follow the board: check its snapshot and settings every few seconds (cheap file stats, no network).
        refreshTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.sync() }
        NotificationCenter.default.addObserver(forName: NSApplication.willTerminateNotification, object: nil, queue: .main) { [weak self] _ in
            self?.removeStatus()
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            // Give DSH a moment to refresh the board after waking up before fetching by ourselves.
            self?.wokeAt = Date()
        }
        sync()
        applyVisibility(force: true)
    }

    // MARK: Visibility ("Show the pet on the desktop" in the Workboard settings)

    var shown: Bool?

    func applyVisibility(force: Bool = false) {
        let visible = state.board.petVisible
        guard force || visible != shown else { return }
        shown = visible
        if visible {
            petWindow.orderFrontRegardless()
        } else {
            hideBubble()
            petWindow.orderOut(nil)
        }
        if !force { petLog(visible ? "shown (Workboard settings)" : "hidden (Workboard settings)") }
        writeStatus()
    }

    /// Lets the Workboard settings page say whether the pet is running and shown.
    var statusPath: String? { pluginDir.map { ($0 as NSString).appendingPathComponent("pet-status.json") } }

    func writeStatus() {
        guard let path = statusPath else { return }
        let body: [String: Any] = ["pid": Int(ProcessInfo.processInfo.processIdentifier), "visible": shown ?? false,
                                   "updatedAt": ISO8601DateFormatter().string(from: Date())]
        if let data = try? JSONSerialization.data(withJSONObject: body) {
            try? data.write(to: URL(fileURLWithPath: path), options: .atomic)
        }
    }

    func removeStatus() {
        guard let path = statusPath else { return }
        try? FileManager.default.removeItem(atPath: path)
    }

    // MARK: Data (follow the board, fall back to the CLI)

    var wokeAt: Date?
    var lastDataMtime: Date?
    var lastSettingsMtime: Date?
    var lastReleaseMtime: Date?
    var lastCliAt: Date?

    var pluginDir: String? { config?.dshHome.map { ($0 as NSString).appendingPathComponent("plugins/dsh-plugin-workboard") } }

    func mtime(_ path: String) -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date
    }

    /// Settings first (applied at once), then the board snapshot; fetch with the CLI only when the board is not refreshing.
    func sync() {
        guard let dir = pluginDir else { return }
        let settingsPath = (dir as NSString).appendingPathComponent("settings.json")
        var settingsChanged = false
        if let m = mtime(settingsPath), m != lastSettingsMtime {
            let first = lastSettingsMtime == nil
            lastSettingsMtime = m
            if let data = FileManager.default.contents(atPath: settingsPath), let board = try? JSONDecoder().decode(BoardSettings.self, from: data) {
                state.board = board
                petLanguage = board.language
                settingsChanged = !first
                if !first {
                    petLog("board settings changed: prs=\(board.showPullRequests) jira=\(board.showJira) support=\(board.showJiraSupport) " +
                           "assigned=\(board.showJiraAssigned) mentions=\(board.showJiraMentions) lang=\(board.language) refresh=\(board.autoRefresh ? "\(Int(board.refreshMinutes))m" : "off")")
                }
                petView.toolTip = summaryLine()
                petView.needsDisplay = true
                if shown != nil { applyVisibility() }
            }
        }

        let releasePath = (dir as NSString).appendingPathComponent("release-approval-state.json")
        if let m = mtime(releasePath), m != lastReleaseMtime {
            lastReleaseMtime = m
            if let data = FileManager.default.contents(atPath: releasePath),
               let releases = try? JSONDecoder().decode(ReleaseApprovalFile.self, from: data) {
                announceReleases(releases.records)
            }
        }

        let dataPath = (dir as NSString).appendingPathComponent("data.json")
        if let m = mtime(dataPath), m != lastDataMtime {
            lastDataMtime = m
            if let data = FileManager.default.contents(atPath: dataPath), let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data) {
                let at = snapshot.generatedAt.flatMap(parseDate) ?? m
                // Ignore a board snapshot older than what the CLI just fetched.
                if lastCliAt.map({ at >= $0 }) ?? true {
                    apply(.success(snapshot), source: "board", at: at)
                    return
                }
            }
        }

        // The board refreshes every refreshMinutes while DSH runs; a much older snapshot means DSH is not running.
        let interval = state.board.refreshMinutes * 60
        let newest = [lastDataMtime, lastCliAt].compactMap { $0 }.max()
        let boardAlive = lastDataMtime.map { Date().timeIntervalSince($0) < interval + 90 } ?? false
        if let woke = wokeAt {
            if Date().timeIntervalSince(woke) < 90 { return }
            wokeAt = nil
        }
        // A hidden pet does not fetch on its own; it still follows the board snapshot quietly.
        if !boardAlive && state.board.petVisible && (settingsChanged || (state.board.autoRefresh && (newest.map { Date().timeIntervalSince($0) >= interval } ?? true))) {
            refresh()
        }
    }


    func loadConfig() {
        guard let data = FileManager.default.contents(atPath: Self.configPath) else {
            state.lastError = "Missing \(Self.configPath)"
            return
        }
        do {
            config = try JSONDecoder().decode(PetConfig.self, from: data)
        } catch {
            state.lastError = "Invalid config: \(error.localizedDescription)"
        }
    }

    func buildWindows() {
        let size = stickers != nil ? NSSize(width: 132, height: 140) : NSSize(width: 112, height: 108)
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        var origin = NSPoint(x: screen.maxX - size.width - 24, y: screen.minY + 24)
        if let saved = UserDefaults.standard.array(forKey: "origin") as? [Double], saved.count == 2 {
            let p = NSPoint(x: saved[0], y: saved[1])
            if NSScreen.screens.contains(where: { $0.frame.insetBy(dx: -40, dy: -40).contains(p) }) { origin = p }
        }
        petWindow = makePanel(NSRect(origin: origin, size: size))
        petView = PetView(frame: NSRect(origin: .zero, size: size), state: state)
        petView.onClick = { [weak self] in self?.showMenu() }
        petView.onMoved = { [weak self] in self?.positionBubble() }
        petWindow.contentView = petView
        // Shown by applyVisibility() once the Workboard settings are read.

        bubbleWindow = makePanel(NSRect(x: 0, y: 0, width: 200, height: 60))
        bubbleView = BubbleView(frame: bubbleWindow.contentView!.bounds)
        bubbleView.autoresizingMask = [.width, .height]
        bubbleView.onClick = { [weak self] in
            self?.hideBubble()
            self?.showMenu()
        }
        bubbleWindow.contentView = bubbleView
    }

    func makePanel(_ rect: NSRect) -> NSPanel {
        let panel = NSPanel(contentRect: rect, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        return panel
    }

    // MARK: Refresh

    func refresh() {
        guard let config, !state.refreshing else {
            petView?.needsDisplay = true
            return
        }
        state.refreshing = true
        petView.needsDisplay = true
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let result = Self.runCli(config)
            DispatchQueue.main.async {
                guard let self else { return }
                self.state.refreshing = false
                self.lastCliAt = Date()
                self.apply(result, source: "cli", at: Date())
            }
        }
    }

    func apply(_ result: Result<Snapshot, Error>, source: String, at: Date) {
        state.lastRefresh = at
        switch result {
        case .success(let snapshot):
            state.snapshot = snapshot
            state.lastError = nil
            state.initializeIfNeeded()
            announce()
            let failing = state.failingPRs.map { "\(repoShort($0.repo))#\($0.number)" }.joined(separator: ",")
            let jira = snapshot.jira?.enabled == false ? "hidden" : snapshot.jira?.ok == true ? "ok" : (snapshot.jira?.error ?? "missing")
            let github = snapshot.github?.enabled == false ? "hidden" : snapshot.github?.ok == true ? "ok" : (snapshot.github?.error ?? "missing")
            petLog("refresh ok (\(source)): mood=\(state.mood) failing=[\(failing)] unread-failing=\(state.unacknowledgedFailing.count) " +
                   "issues=\(state.openIssues.count) new-issues=\(state.newIssues.count) mentions=\(state.mentions.count) new-mentions=\(state.newMentions.count) " +
                   "jira=\(jira) github=\(github)")
        case .failure(let error):
            state.lastError = error.localizedDescription
            petLog("refresh failed (\(source)): \(error.localizedDescription)")
        }
        petView.toolTip = summaryLine()
        petView.needsDisplay = true
    }

    static func runCli(_ config: PetConfig) -> Result<Snapshot, Error> {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: config.node)
        var args = [config.cli]
        if let home = config.dshHome { args += ["--dsh-home", home] }
        process.arguments = args
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:" + (env["PATH"] ?? "")
        process.environment = env
        let out = Pipe()
        process.standardOutput = out
        process.standardError = FileHandle.nullDevice
        do {
            try process.run()
        } catch {
            return .failure(error)
        }
        let killer = DispatchWorkItem { if process.isRunning { process.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + 90, execute: killer)
        let data = out.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        killer.cancel()
        do {
            return .success(try JSONDecoder().decode(Snapshot.self, from: data))
        } catch {
            let text = String(data: data.prefix(200), encoding: .utf8) ?? ""
            return .failure(NSError(domain: "WorkboardPet", code: 1, userInfo: [NSLocalizedDescriptionKey: "Bad CLI output: \(text)"]))
        }
    }

    // MARK: Bubble

    func releaseEventKey(_ record: ReleaseRecord) -> String? {
        if record.status == "completed", let conclusion = record.conclusion {
            return "\(record.runId)|completed|\(conclusion)"
        }
        if !record.cannotApprove.isEmpty {
            return "\(record.runId)|blocked|\(record.cannotApprove.sorted().joined(separator: ","))"
        }
        return nil
    }

    /// Release state is independent of the board snapshot. The first read establishes a baseline; later events bubble once.
    func announceReleases(_ records: [ReleaseRecord]) {
        let keyed = records.compactMap { record -> (record: ReleaseRecord, key: String)? in
            releaseEventKey(record).map { (record, $0) }
        }
        let known = state.knownReleaseEvents
        let fresh = state.releasesInitialized ? keyed.filter { !known.contains($0.key) } : []
        state.releasesInitialized = true
        guard state.board.petBubbleReleases else {
            state.knownReleaseEvents = known.union(keyed.map(\.key))
            return
        }

        let ordered = fresh.sorted { left, right in
            func priority(_ record: ReleaseRecord) -> Int {
                if record.status == "completed" && record.conclusion != "success" { return 0 }
                if !record.cannotApprove.isEmpty { return 1 }
                return 2
            }
            return priority(left.record) < priority(right.record)
        }
        guard !ordered.isEmpty else { return }
        state.knownReleaseEvents = known.union(ordered.map(\.key))
        releaseBubbleQueue.append(contentsOf: ordered)
        showNextReleaseBubble()
    }

    func showNextReleaseBubble() {
        guard releaseQueueTimer == nil, !releaseBubbleQueue.isEmpty else { return }
        let event = releaseBubbleQueue.removeFirst()
        let record = event.record
        let service = repoShort(record.repo)
        if record.status == "completed", record.conclusion == "success" {
            let approved = record.approvals.isEmpty ? "" : "\n\(record.approvals.joined(separator: ", "))"
            showBubble(L("releasePassed", ["name": service, "version": record.version]) + approved,
                       tint: .systemGreen, key: "release-\(event.key)")
        } else if record.status == "completed" {
            showBubble(L("releaseFailed", ["name": service, "version": record.version]) + "\nPR #\(record.prNumber)",
                       tint: .systemRed, key: "release-\(event.key)")
        } else {
            showBubble(L("releaseApproval", ["name": service, "version": record.version]) + "\n\(record.cannotApprove.joined(separator: ", "))",
                       tint: .systemOrange, key: "release-\(event.key)")
        }
        releaseQueueTimer = Timer.scheduledTimer(withTimeInterval: 13, repeats: false) { [weak self] _ in
            self?.releaseQueueTimer = nil
            self?.showNextReleaseBubble()
        }
    }

    /// Speak up once per new event: newly failing PRs first, then new mentions, then new assignments.
    func announce() {
        // Only a successful GitHub fetch says anything about failures. When it failed (e.g. a timeout right
        // after the Mac wakes up) the PR list is empty, which must not clear the announced / acknowledged
        // state; otherwise the next good refresh would announce every acknowledged failure again.
        let githubOk = state.snapshot?.github?.ok == true && state.showsPRs
        let failing = githubOk ? state.failingPRs : []
        let known = state.knownFailing
        let newlyFailing = failing.filter { !known.contains(state.signature($0)) }
        if githubOk {
            state.knownFailing = Set(failing.map(state.signature))
            // Drop acknowledgements of failures that are gone, so a recurrence alarms again.
            state.acknowledgedFailing = state.acknowledgedFailing.intersection(state.knownFailing)
        }
        let label = state.snapshot?.github?.jenkinsLabel ?? "Jenkins"

        // Jenkins builds that passed since the last refresh (the first run only records them).
        let passedPairs = (githubOk ? state.snapshot?.github?.items ?? [] : []).flatMap { pr in
            pr.jenkins.filter { $0.state == "success" }.map { (pr: pr, build: $0, key: "\(pr.id)|\($0.name)|\($0.url ?? "")") }
        }
        let knownPassed = state.knownPassed
        let freshPassed = state.passedInitialized ? passedPairs.filter { !knownPassed.contains($0.key) } : []
        if githubOk {
            state.knownPassed = Set(passedPairs.map(\.key))
            state.passedInitialized = true
        }

        // One bubble per refresh, by priority; event kinds switched off in the settings fall through to the next one.
        let board = state.board
        if board.petBubbleFailures, let pr = newlyFailing.first {
            let failedBuild = pr.jenkins.first { $0.state == "failure" || $0.state == "error" }
            let what = failedBuild.map { L("buildFailed", ["name": "\(label) \($0.name)"]) }
                ?? (pr.failures.first.map { L("buildFailed", ["name": $0.source]) } ?? L("checksFailed"))
            let reason = state.board.prShowFailureReasons ? pr.failures.first.map { "\n\(clip($0.summary, 80))" } ?? "" : ""
            showBubble("\(what)\n\(repoShort(pr.repo))#\(pr.number)\(reason)", tint: .systemRed, key: "fail-\(pr.id)")
        } else if board.petBubbleBuilds, let first = freshPassed.first {
            let builds = freshPassed.filter { $0.pr.id == first.pr.id }.map(\.build.name).joined(separator: ", ")
            let green = first.pr.overall == "success" ? "\n" + L("allGreen") : ""
            showBubble("\(L("buildPassed", ["name": "\(label) \(builds)"]))\n\(repoShort(first.pr.repo))#\(first.pr.number) \(clip(first.pr.title, 60))\(green)",
                       tint: .systemGreen, key: "pass-\(first.key)")
        } else if board.petBubbleMentions, let mention = state.newMentions.first {
            showBubble("\(L("mentionedYou", ["name": mention.author]))\(stampSuffix(mention.created))\n\(mention.issueKey): \(clip(mention.excerpt, 70))", tint: .systemBlue, key: "m-\(mention.id)")
        } else if board.petBubbleAssignments, let issue = state.newIssues.first {
            let from = issue.reporter.map { L("from", ["name": $0]) } ?? ""
            showBubble("\(issue.bucket == "support" ? L("newSupport") : L("newAssignment"))\(from)\(stampSuffix(issue.updated))\n\(issue.key): \(clip(issue.summary, 70))",
                       tint: .systemOrange, key: "i-\(issue.key)")
        }
    }

    func showBubble(_ text: String, tint: NSColor, key: String) {
        guard key != lastBubbleKey, state.board.petVisible else { return }
        lastBubbleKey = key
        petLog("bubble shown: \(key)")
        bubbleView.text = text
        bubbleView.tint = tint
        let size = BubbleView.size(for: text)
        bubbleWindow.setContentSize(size)
        positionBubble()
        bubbleWindow.orderFrontRegardless()
        bubbleTimer?.invalidate()
        bubbleTimer = Timer.scheduledTimer(withTimeInterval: 12, repeats: false) { [weak self] _ in self?.hideBubble() }
    }

    func hideBubble() {
        bubbleWindow.orderOut(nil)
    }

    func positionBubble() {
        guard let bubbleWindow, bubbleWindow.isVisible || !bubbleView.text.isEmpty else { return }
        let pet = petWindow.frame
        var x = pet.midX - bubbleWindow.frame.width / 2
        let screen = petWindow.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? .zero
        x = min(max(x, screen.minX + 4), screen.maxX - bubbleWindow.frame.width - 4)
        bubbleWindow.setFrameOrigin(NSPoint(x: x, y: pet.maxY - 6))
    }

    // MARK: Menu

    func repoShort(_ repo: String) -> String { repo.split(separator: "/").last.map(String.init) ?? repo }

    func summaryLine() -> String {
        let updated = relative(state.lastRefresh)
        if let error = state.sourceError, state.snapshot == nil { return "\(L("app")): \(error)" }
        return L("summary", ["app": L("app"), "failing": state.failingPRs.count, "unread": state.unacknowledgedFailing.count,
                             "issues": state.newIssues.count, "mentions": state.newMentions.count, "time": updated])
    }

    func showMenu() {
        let menu = NSMenu()
        menu.autoenablesItems = false
        let header = NSMenuItem(title: state.refreshing ? L("refreshing", ["app": L("app")]) : L("updated", ["app": L("app"), "time": relative(state.lastRefresh)]),
                                action: nil, keyEquivalent: "")
        header.isEnabled = false
        menu.addItem(header)
        if let error = state.sourceError {
            for line in error.split(separator: "\n") { addInfo(menu, "⚠︎ \(clip(String(line), 90))") }
        }

        let label = state.snapshot?.github?.jenkinsLabel ?? "Jenkins"
        let acknowledged = state.acknowledgedFailing
        if state.showsPRs {
            menu.addItem(.separator())
            addSection(menu, L("failingPrs", ["n": state.failingPRs.count]))
            if state.failingPRs.isEmpty { addInfo(menu, "    " + L("allGreenItem")) }
            for pr in state.failingPRs {
                let seenMark = acknowledged.contains(state.signature(pr)) ? L("read") : ""
                let builds = pr.jenkins.filter { $0.state == "failure" || $0.state == "error" }.map { "\(label) \($0.name)" }
                let ci = pr.ciState == "failure" ? ["CI"] : []
                addLink(menu, "✗ \(repoShort(pr.repo))#\(pr.number)  \((ci + builds).joined(separator: ", "))\(seenMark)", pr.url, tip: pr.title)
                for failure in pr.failures.prefix(state.board.prShowFailureReasons ? 3 : 0) {
                    addLink(menu, "      \(failure.source): \(clip(failure.summary, 70))", failure.url ?? pr.url, tip: failure.summary)
                }
            }

            let others = (state.snapshot?.github?.items ?? []).filter { $0.overall != "failure" }
            if !others.isEmpty {
                menu.addItem(.separator())
                addSection(menu, L("myPrs", ["n": others.count]))
                for pr in others.prefix(10) {
                    func mark(_ s: String) -> String { s == "success" ? "✓" : (s == "failure" || s == "error") ? "✗" : s == "pending" ? "⏳" : "–" }
                    let builds = pr.jenkins.map { "\($0.name) \(mark($0.state))" }.joined(separator: " · ")
                    let lead = pr.overall == "success" ? "✓" : pr.overall == "pending" ? "⏳" : "•"
                    let detail = [pr.ciState != "none" ? "CI \(mark(pr.ciState))" : "", builds.isEmpty ? "" : "\(label) \(builds)"]
                        .filter { !$0.isEmpty }.joined(separator: "  ")
                    addLink(menu, "\(lead) \(repoShort(pr.repo))#\(pr.number)  \(detail)", pr.url, tip: pr.title)
                }
            }
        }

        let issues = state.openIssues
        let seen = state.seenIssueKeys
        if state.showsIssues {
            menu.addItem(.separator())
            addSection(menu, L("assignedToMe", ["n": state.newIssues.count]))
            if issues.isEmpty { addInfo(menu, "    " + L("nothingOpen")) }
            for issue in issues.prefix(10) {
                let mark = seen.contains(issue.key) ? "•" : L("new")
                let kind = issue.bucket == "support" ? L("support") : ""
                addLink(menu, "\(mark) \(issue.key)  \(clip(issue.summary, 60))  [\(kind)\(issue.status)]", issue.url, tip: issue.summary)
            }
        }

        let since = state.mentionsSeenAt
        if state.showsMentions {
            menu.addItem(.separator())
            addSection(menu, L("mentions", ["n": state.newMentions.count]))
            if state.mentions.isEmpty { addInfo(menu, "    " + L("noMentions")) }
            for mention in state.mentions.prefix(6) {
                let isNew = (parseDate(mention.created) ?? .distantPast) > since
                addLink(menu, "\(isNew ? L("new") : "•") \(mention.author) \(L("on")) \(mention.issueKey) · \(relative(parseDate(mention.created)))  \(clip(mention.excerpt, 55))",
                        mention.commentUrl, tip: mention.excerpt)
            }
        }

        menu.addItem(.separator())
        addAction(menu, L("markRead"), #selector(markRead))
        addAction(menu, L("refreshNow"), #selector(refreshNow))
        if config?.openAppPath != nil { addAction(menu, L("openDsh"), #selector(openApp)) }
        addAction(menu, L("quit"), #selector(quit))

        hideBubble()
        menu.popUp(positioning: nil, at: NSPoint(x: petView.bounds.midX, y: petView.bounds.maxY - 8), in: petView)
    }

    func addSection(_ menu: NSMenu, _ title: String) {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.attributedTitle = NSAttributedString(string: title, attributes: [.font: NSFont.boldSystemFont(ofSize: 12)])
        item.isEnabled = false
        menu.addItem(item)
    }

    func addInfo(_ menu: NSMenu, _ title: String) {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.isEnabled = false
        menu.addItem(item)
    }

    func addLink(_ menu: NSMenu, _ title: String, _ url: String, tip: String? = nil) {
        let item = NSMenuItem(title: title, action: #selector(openLink(_:)), keyEquivalent: "")
        item.target = self
        item.representedObject = url
        item.toolTip = tip
        menu.addItem(item)
    }

    func addAction(_ menu: NSMenu, _ title: String, _ selector: Selector) {
        let item = NSMenuItem(title: title, action: selector, keyEquivalent: "")
        item.target = self
        menu.addItem(item)
    }

    @objc func openLink(_ sender: NSMenuItem) {
        guard let value = sender.representedObject as? String, let url = URL(string: value) else { return }
        NSWorkspace.shared.open(url)
    }

    @objc func markRead() {
        state.markAllRead()
        hideBubble()
        petView.toolTip = summaryLine()
        petView.needsDisplay = true
    }

    @objc func refreshNow() { refresh() }

    @objc func openApp() {
        guard let path = config?.openAppPath else { return }
        NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: path), configuration: NSWorkspace.OpenConfiguration())
    }

    @objc func quit() { NSApp.terminate(nil) }
}

// MARK: - Preview (debugging aid): WorkboardPet --render-preview <file.png>

func renderPreview(to path: String) {
    if let data = FileManager.default.contents(atPath: AppDelegate.configPath),
       let config = try? JSONDecoder().decode(PetConfig.self, from: data), let icon = config.iconPath {
        silhouette = SilhouetteArt(path: icon)
    }
    if let data = FileManager.default.contents(atPath: AppDelegate.configPath),
       let config = try? JSONDecoder().decode(PetConfig.self, from: data), let images = config.moodImages {
        stickers = StickerArt(paths: images)
    }
    func snapshot(_ json: String) -> Snapshot? { try? JSONDecoder().decode(Snapshot.self, from: Data(json.utf8)) }
    let future = isoFormatter.string(from: Date().addingTimeInterval(3600))
    let failing = #"{"jira":{"ok":true,"items":[],"mentions":[]},"github":{"ok":true,"jenkinsLabel":"CI","items":[{"id":"p1","repo":"org/app","number":12,"title":"t","url":"u","overall":"failure","ciState":"success","jenkins":[{"name":"pr-merge","state":"error","url":null}],"failures":[]}]}}"#
    let excited = #"{"jira":{"ok":true,"items":[{"key":"PROJ-9","url":"u","summary":"s","status":"To Do","statusCategory":"new","bucket":"assigned","reporter":"Ann"}],"mentions":[{"id":"m1","issueKey":"PROJ-1","issueSummary":"s","commentUrl":"u","author":"Ann","created":"\#(future)","excerpt":"hi"}]},"github":{"ok":true,"items":[]}}"#
    let happy = #"{"jira":{"ok":true,"items":[],"mentions":[]},"github":{"ok":true,"items":[]}}"#
    let cases: [(String?, String?, Bool)] = [(happy, nil, false), (failing, nil, false), (failing, nil, true), (excited, nil, false), (nil, "offline", false)]
    let cell = stickers != nil ? NSSize(width: 132, height: 140) : NSSize(width: 112, height: 108)
    let bubbleText = "CI pr-merge failed\napp#12\nThis commit cannot be built"
    let bubbleSize = BubbleView.size(for: bubbleText)
    let canvas = NSImage(size: NSSize(width: cell.width * 5 + 40 + bubbleSize.width, height: max(cell.height, bubbleSize.height) + 20))
    canvas.lockFocus()
    NSColor(white: 0.93, alpha: 1).setFill()
    NSRect(origin: .zero, size: canvas.size).fill()
    for (index, item) in cases.enumerated() {
        let state = PetState()
        state.snapshot = item.0.flatMap(snapshot)
        state.lastError = item.1
        state.previewAcknowledged = item.2
        let view = PetView(frame: NSRect(origin: .zero, size: cell), state: state)
        view.tick()
        if let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
            view.cacheDisplay(in: view.bounds, to: rep)
            rep.draw(in: NSRect(x: 10 + CGFloat(index) * cell.width, y: 10, width: cell.width, height: cell.height))
        }
    }
    let bubble = BubbleView(frame: NSRect(origin: .zero, size: bubbleSize))
    bubble.text = bubbleText
    bubble.tint = .systemRed
    if let rep = bubble.bitmapImageRepForCachingDisplay(in: bubble.bounds) {
        bubble.cacheDisplay(in: bubble.bounds, to: rep)
        rep.draw(in: NSRect(x: 30 + cell.width * 5, y: 10, width: bubble.bounds.width, height: bubble.bounds.height))
    }
    canvas.unlockFocus()
    if let tiff = canvas.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

/// Debugging aid: draw every processed sticker on a dark background to check the background removal.
func renderStickerCheck(to path: String) {
    _ = NSApplication.shared
    guard let data = FileManager.default.contents(atPath: AppDelegate.configPath),
          let config = try? JSONDecoder().decode(PetConfig.self, from: data), let paths = config.moodImages,
          let set = StickerArt(paths: paths) else { return }
    let moods: [Mood] = [.happy, .alarm, .watching, .excited, .confused]
    let cell: CGFloat = 200
    let canvas = NSImage(size: NSSize(width: cell * CGFloat(moods.count), height: cell))
    canvas.lockFocus()
    NSColor(srgbRed: 0.18, green: 0.32, blue: 0.36, alpha: 1).setFill()
    NSRect(origin: .zero, size: canvas.size).fill()
    for (i, mood) in moods.enumerated() {
        guard let image = set.image(for: mood) else { continue }
        let k = min((cell - 16) / image.size.width, (cell - 16) / image.size.height)
        image.draw(in: NSRect(x: CGFloat(i) * cell + (cell - image.size.width * k) / 2, y: (cell - image.size.height * k) / 2,
                              width: image.size.width * k, height: image.size.height * k))
    }
    canvas.unlockFocus()
    if let tiff = canvas.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

if let index = CommandLine.arguments.firstIndex(of: "--render-stickers"), index + 1 < CommandLine.arguments.count {
    renderStickerCheck(to: CommandLine.arguments[index + 1])
    exit(0)
}

if let index = CommandLine.arguments.firstIndex(of: "--render-preview"), index + 1 < CommandLine.arguments.count {
    _ = NSApplication.shared
    renderPreview(to: CommandLine.arguments[index + 1])
    exit(0)
}

if CommandLine.arguments.contains("--release-self-test") {
    petLanguage = "zh"
    let delegate = AppDelegate()
    let success = ReleaseRecord(runId: 101, repo: "ExampleOrg/example-service", prNumber: 42, version: "1.2.3",
                                url: "https://example.test/run/101", status: "completed", conclusion: "success",
                                approvals: ["prod-uk", "prod-eu"], cannotApprove: [], completedAt: "2026-01-02T09:00:00Z")
    let blocked = ReleaseRecord(runId: 102, repo: "ExampleOrg/example-service", prNumber: 42, version: "1.2.3",
                                url: "https://example.test/run/102", status: "in_progress", conclusion: nil,
                                approvals: ["prod-uk"], cannotApprove: ["prod-ca"], completedAt: nil)
    guard delegate.releaseEventKey(success) == "101|completed|success",
          delegate.releaseEventKey(blocked) == "102|blocked|prod-ca",
          L("releasePassed", ["name": delegate.repoShort(success.repo), "version": success.version]).contains("生产发布完成"),
          L("releaseApproval", ["name": delegate.repoShort(blocked.repo), "version": blocked.version]).contains("等待人工审批") else {
        fputs("release self-test failed\n", stderr)
        exit(1)
    }
    print("release self-test passed")
    exit(0)
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
