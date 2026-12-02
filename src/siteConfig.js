/**
 * 开源说明、仓库入口与自愿赞赏配置
 * 首次访问会自动弹出，顶栏常驻「公告·赞赏」入口可随时重新打开。
 */
export const SITE_CONFIG = {
  licenseName: 'AGPL-3.0',
  githubUrl: 'https://github.com/jaluova/uib68-digital-clock',
  githubHint: '完整源码、30 步接线和本地运行说明，欢迎 Star 或提 Issue',
  sponsorQrSrc: './assets/wechat-sponsor.png',
  sponsorCaption: '微信扫码赞赏 · 随缘请杯咖啡',
  sponsorSub: '纯自愿，所有功能完全免费',
  sponsorTitle: '写在前面',
  announcement: {
    enabled: true,
    autoOpen: true, // 首次访问自动弹出；URL 加 ?notice=1 可强制预览
    version: '2026-04-oss-v3', // 修改版本号后，之前勾过「下次不再弹出」的访客会重新看到
    paragraphs: [
      '给数电课设做的 UIB-68 双面包板 24 小时电子钟交互仿真，按 AGPL-3.0 协议开源，直接免费用。',
      '这版精简保留了最核心的 24H 基础电路（14 颗芯片、30 步接线）：可以跟着一步步装，也可以解锁后自己插拔改线、用逻辑笔测引脚电平，或在右侧面板看 5 通道时序波形。',
      '如果刚好帮你省了点排错时间，欢迎去 GitHub 点个 Star；顺手想请杯咖啡也可以随缘赞赏，不打赏一样完整可用。',
    ],
    pendingLinksNote: '',
    dismissLabel: '下次不再弹出',
    confirmLabel: '开始用',
  },
};
