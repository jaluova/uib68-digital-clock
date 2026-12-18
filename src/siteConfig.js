/** 顶栏帮助、仓库入口与自愿赞赏。设置 autoOpen 可恢复首访弹窗。 */
export const SITE_CONFIG = {
  licenseName: 'AGPL-3.0',
  githubUrl: 'https://github.com/jaluova/uib68-digital-clock',
  githubHint: '完整源码、30 步接线和本地运行说明，欢迎 Star 或提 Issue',
  sponsorQrSrc: './assets/wechat-sponsor.png',
  sponsorCaption: '微信扫码赞赏 · 随缘请杯咖啡',
  sponsorSub: '纯自愿，所有功能完全免费',
  sponsorTitle: '操作帮助与开源说明',
  announcement: {
    enabled: true,
    autoOpen: false, // ?notice=1 可强制预览
    version: '2026-12-workbench',
    paragraphs: [
      '打开时已装好全板。选「从头搭建」从第 1 步接线，或点击模块查看局部。点虚线逐条装入，也可以一次装入本步及之前的接线。',
      '拖动平移，滚轮或双指缩放。浏览时点芯片查看引脚，接线时点两孔连线、点线拔除。用逻辑笔点击导线或引脚测电平。',
      '在「示波」中跳到进位或跨日前，点「单步」发送一个秒脉冲并暂停。用「继续」恢复走时。',
      'V 浏览　W 接线　P 逻辑笔　R 标尺　0 全板　D 面板　F 专注　空格 暂停　Esc 取消。⌘ / Ctrl + Z 撤销，加 Shift 重做。',
      'UIB-68 数字电子钟按 AGPL-3.0 协议开源，所有功能免费使用。',
    ],
    pendingLinksNote: '',
    dismissLabel: '下次不再弹出',
    confirmLabel: '返回实验台',
  },
};
