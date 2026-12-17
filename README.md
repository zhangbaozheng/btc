# Satoshi BTC Miner Pressure Terminal

专业 BTC 链上数据分析终端：Coinbase BTC/USD 实时行情、矿工收入比、50% 压力线、价格情景试算、历史事件复盘、CSV 导出与移动端布局。

## 运行完整终端

```powershell
npm install
npm run sync
npm run dev
```

打开 `http://localhost:4317`。行情服务连接 Coinbase Exchange WebSocket；断线时使用同交易对 REST 快照，并在页面标注连接状态。若 Windows 已配置系统代理，服务会复用当前代理，不修改系统网络设置。

## GitHub Pages

`docs/index.html` 是无服务端的静态快照，使用最后一次同步的真实日线数据生成。GitHub Actions 会在推送到 `main` 后部署到 Pages。静态页面明确标注快照日期，不伪装成实时行情；完整实时终端需要运行 Node 服务。

## 数据与口径

日线来源为 Coin Metrics Community API，字段为 `PriceUSD`、`IssTotNtv`、`FeeTotNtv`；数据许可为 CC BY-NC 4.0。总收入口径使用发行量加手续费，发行口径排除手续费。计算严格要求连续 365 个完整 UTC 日，不补零、不插值。

`npm test` 运行 T01–T13 计算和数据契约测试；`npm run build` 执行类型检查与生产构建。可用 `npm run import -- path/to/data.csv` 导入规范 CSV：`date,price_usd,issuance_btc,fees_btc`。
