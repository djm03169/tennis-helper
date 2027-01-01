#!/bin/zsh -l
[ -f ~/.zshrc ] && source ~/.zshrc 2>/dev/null
cd "$(dirname "$0")" || exit 1
node auto-deploy.mjs
echo "창을 닫아도 돼요."
