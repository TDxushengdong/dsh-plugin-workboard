#!/bin/bash
# Download one sticker per pet state from the "Blue Fish Archive" (https://github.com/EDMOK/blue-fish-archive,
# https://fisharchive.cc/), a fan sticker collection of the DeepSeek whale girl.
#
# Credits: original whale girl character by the author at https://space.bilibili.com/4456176; DeepSeek maid whale girl
# redesign by ZipZipPipe (https://space.bilibili.com/4168597), licensed CC BY-NC-SA 4.0 (non-commercial);
# archive by EDMOK. The images are downloaded for personal, local use only and are not part of this repository.
#
# Usage: pet/fetch-blue-fish-stickers.sh [target dir]   (default: ~/.config/workboard-pet/stickers)
set -euo pipefail
DIR="${1:-$HOME/.config/workboard-pet/stickers}"
BASE="https://raw.githubusercontent.com/EDMOK/blue-fish-archive/main/large"
mkdir -p "$DIR"
fetch() {
  curl -sfL --retry 2 -m 60 -o "$DIR/$1.webp" "$BASE/$2.webp" && echo "  $1 <- $2"
}
echo "Downloading stickers to $DIR"
fetch happy    deepseek-biancheng-dafeiyu      # "okay, now I am a big fat fish"
fetch alarm    deepseek-da-ku                  # crying: a PR is failing
fetch watching deepseek-baozhe-jingyu-shuijiao # asleep with a whale: failure acknowledged, waiting
fetch excited  deepseek-dengyan-zhangzui       # shouting: someone needs you
fetch confused deepseek-dingzhe-wenhao         # question mark: refresh failed
cat > "$DIR/CREDITS.txt" <<'TXT'
Stickers from the Blue Fish Archive (https://github.com/EDMOK/blue-fish-archive, https://fisharchive.cc/).
Original character: https://space.bilibili.com/4456176
DeepSeek maid whale girl redesign: ZipZipPipe (https://space.bilibili.com/4168597), CC BY-NC-SA 4.0
Personal, non-commercial use only.
TXT
