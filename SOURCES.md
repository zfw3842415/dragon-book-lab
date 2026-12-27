# 作者与资料来源

[George（@zfw3842415）](https://github.com/zfw3842415) · [项目源码](https://github.com/zfw3842415/dragon-book-lab) · [在线课程](https://zfw3842415.github.io/dragon-book-lab/)

## 教材

《编译原理》第 2 版，机械工业出版社，2009 年。原著 *Compilers: Principles, Techniques, and Tools*, Second Edition。

- 原著作者为 Alfred V. Aho、Monica S. Lam、Ravi Sethi、Jeffrey D. Ullman。
- 中文版由赵建华、郑滔、戴新宇翻译。
- 章节和页码以中文扫描版目录为准。内容经过重新编排和讲解，习题中的程序与数据用于本课程。在线站点和仓库不分发原书。
- 编译工作台为 TypeScript 编写的块语言教学实现。额外的作用域、边界检查和运行时跟踪记录用于显示程序状态。附录 B 的图形实验采用二维例子。

## 交互与视觉参考

| 资料 | 借鉴的做法 |
| --- | --- |
| [Well-Kept Secrets](https://well-kept-secrets.vercel.app/) | 把讲述和读者操作安排在同一个视图中 |
| [Apple Human Interface Guidelines · Motion](https://developer.apple.com/design/human-interface-guidelines/motion) | 用位置和时间说明前后关系，提供减少动态效果选项 |
| [Apple · Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/) | 直接操纵、连续反馈和可中断的过渡 |
| [Google Material Design · Accessibility](https://m3.material.io/foundations/accessible-design/overview) | 键盘焦点、可读标签、触控和不同屏幕的布局 |
| [Bartosz Ciechanowski · Mechanical Watch](https://ciechanow.ski/mechanical-watch/) | 为图解配上可以连续改变示例参数的控件 |
| [Bret Victor · Learnable Programming](https://worrydream.com/LearnableProgramming/) | 把程序状态和中间值呈现给学习者 |
| [Compiler Explorer](https://godbolt.org/) 与 [Python Tutor](https://pythontutor.com/) | 源码与指令的关联、单步观察变量 |
| [Flipdisc](https://flipdot.io/) | 参考实体翻点屏的动作机制 |
| [MathWorld · Dragon Curve](https://mathworld.wolfram.com/DragonCurve.html) 与 [Wolfram · Paperfolding Dragon Curve](https://demonstrations.wolfram.com/PaperfoldingDragonCurve) | 封面的递归折叠和转向序列 |
| [The Coding Train · Dragon Curve](https://thecodingtrain.com/challenges/185-dragon-curve/) 与 [The Nature of Code · Fractals](https://natureofcode.com/fractals/) | 迭代过程的可视化与 L 系统重写 |


图解由课程代码按数据绘制。参考网站的图像、视频和前端代码未打入课程包。

## 字形和组件

- 第 1.1 节的字符来自 Daniel Hepper 整理的 [font8x8 公共领域字形表](https://github.com/dhepper/font8x8/blob/master/font8x8_basic.h)，提取了 ASCII 32–126。符号和翻转绘制见 `src/assets/vga.ts` 与 `src/visuals/engine/flip.ts`。
- 拉丁文本及程序代码采用 [Inter](https://github.com/rsms/inter) 和 [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)，经 Fontsource 本地打包。中文优先使用系统字体。
- UI 组件基于 [shadcn/ui](https://ui.shadcn.com/)、Radix 和 [Lucide](https://lucide.dev/)，轮播采用 [Embla Carousel](https://github.com/davidjerleke/embla-carousel)，消息提示采用 [Sonner](https://github.com/emilkowalski/sonner)。
- 图形动画使用 WebGL 2、[Motion](https://motion.dev/)、Canvas 和 SVG。封面由折线、圆角和带倒角的截面生成三维网格。原书对照使用 [PDF.js](https://github.com/mozilla/pdf.js) 与本地 JBIG2 解码模块。
- 组件、字体和运行时依赖的许可文本见 [THIRD_PARTY_NOTICES.txt](./THIRD_PARTY_NOTICES.txt)。
