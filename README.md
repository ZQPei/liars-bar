# 骗子酒馆 · Liar's Bar

零构建依赖的《骗子酒馆（骗子扑克 Liar's Deck + 左轮轮盘）》网页多人联机与单人 AI 对战版，支持 **2–6 人**。

## 功能特性

- **原汁原味骗子扑克 + 6 发左轮轮盘**：每轮指定 Q/K/A 为真牌（小丑牌万能），暗盖打出 1–3 张牌，拍桌喊「骗子！」开牌验真，撒谎或误抓拿起左轮扣动扳机，活到最后即胜！
- **可选恶魔牌扩展**：单出恶魔牌若被下家质疑，反噬除出牌者外全桌所有存活玩家同时扣扳机。
- **好友公网联机 & 单人酒馆 AI**：支持 6 位房间号、微信链接与扫码入座；也可一人随时与 1–5 位酒馆 AI 赌徒飙戏。
- **合成酒馆音效 & 战绩战报**：内置零外部音频的纸牌/左轮咔哒/实弹轰鸣音效；内置北京时间每日与累积统计看板及 SQLite 永久对局战报复盘。

## 本地试玩与测试

```sh
cd /Users/bytedance/workspace/game/liars-bar
node --test
node server.mjs
```

打开 [http://127.0.0.1:8771](http://127.0.0.1:8771) 即可游玩。

## 公网部署

房间服务使用 Cloudflare Workers Free + SQLite Durable Objects，绑定 `https://liars-bar-api.zqlab.top`：

```sh
cd /Users/bytedance/workspace/game/liars-bar
npx wrangler@4 deploy
```
