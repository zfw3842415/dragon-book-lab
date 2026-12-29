# 编译原理 · 交互实验室

[打开课程](https://zfw3842415.github.io/dragon-book-lab/) · [编译工作台](https://zfw3842415.github.io/dragon-book-lab/#/labs/A.9/workbench) · [离线单页](https://zfw3842415.github.io/dragon-book-lab/offline.html) · [参考与素材](./SOURCES.md)

在页头点击九点图标可切换课程，或回到 [CS Labs 课程书架](https://zfw3842415.github.io/cs-labs/) 搜索四门课程的小节与实验。

首页是一条可以折叠和旋转的龙曲线。拖动滑杆，从一条线段构造出 1,024 条线段。点击“龙曲线”可查看文法和本轮改写的符号串。页面把这项小实验和完整目录放在首个 HTML 中，打开时无需等候课程脚本。

[第 1.1 节](https://zfw3842415.github.io/dragon-book-lab/#/learn/1.1)把 `print(3*n)` 拆成语法树、机器指令和一次执行。把乘数从 3 改到 9，观察指令的最后一个字节。固定乘数再改输入 n，比较目标代码和输出。

项目作者为 [George（@zfw3842415）](https://github.com/zfw3842415)。这是按《编译原理》第 2 版中文目录组织的独立交互课程。原书作者、译者和素材来源见 [SOURCES.md](./SOURCES.md)。

## 从哪里开始

| 想弄明白的问题 | 可以动手做的实验 |
| --- | --- |
| 编译与解释在哪一步分开 | [1.1 语言处理器](https://zfw3842415.github.io/dragon-book-lab/#/learn/1.1) |
| 一个输入串如何被识别 | [3.7 正则表达式与自动机](https://zfw3842415.github.io/dragon-book-lab/#/learn/3.7) |
| 向前看一个符号能决定用哪条规则吗 | [4.4 预测分析](https://zfw3842415.github.io/dragon-book-lab/#/learn/4.4) |
| 如何记录尚未确定的跳转地址 | [6.7 回填](https://zfw3842415.github.io/dragon-book-lab/#/learn/6.7) |
| 哪些对象还活着 | [7.6 跟踪回收](https://zfw3842415.github.io/dragon-book-lab/#/learn/7.6) |
| 多条路径上得到的信息如何汇合 | [9.2 数据流分析](https://zfw3842415.github.io/dragon-book-lab/#/learn/9.2) |
| 为什么循环次序会影响缓存 | [11.2 矩阵乘法](https://zfw3842415.github.io/dragon-book-lab/#/learn/11.2) |
| 如何区分不同调用上下文 | [12.6 指针分析](https://zfw3842415.github.io/dragon-book-lab/#/learn/12.6) |
| 一段程序如何一步步执行 | [附录 A 编译工作台](https://zfw3842415.github.io/dragon-book-lab/#/labs/A.9/workbench) |
| 怎样找到线性独立的解 | [附录 B 二维几何演示](https://zfw3842415.github.io/dragon-book-lab/#/learn/B.1) |

## 课程范围

- 12 章、附录 A 和 B，共 106 个教学小节，每节含交互图解、知识讲解、例题、随堂练习和预测任务。
- 477 个讲解条目含教学拆分。默认示例共 1,139 步，另有 261 组预设。每次改动参数都会重新生成演示轨迹。
- 293 道随堂题、106 道预测题和 81 个原书习题页入口。题目为课程编写，原书习题保留页码供对照。
- 回顾页提供各章要点和阅读指引。阅读设置可以切换明暗主题、讲义字号及减少动态效果。
- 学习进度、收藏、笔记和答题记录保存在浏览器内，可从“我的学习”导出或合并 JSON。换设备或从在线版切到离线版前请先导出。

## 交互方式

使用时间轴、播放键或在演示区域左右滑动。正文中用空格播放或暂停，方向键单步，R 回到起点，Ctrl / ⌘ + K 搜索章节和知识点。选择“预测挑战”可以先猜结果，再看对应过程。部分图解支持直接拖动、选择结点或查看关联数据。

编译工作台支持附录 A 的教学块语言。可编辑源码，用 Ctrl / ⌘ + Enter 编译，检查词法单元、语法树、符号表和三地址码。点击指令序号设置断点，执行到断点后可以反向回放。

```c
{
  int i;
  int sum;
  i = 1;
  sum = 0;
  while (i <= 5) {
    sum = sum + i;
    i = i + 1;
  }
}
```

这段程序结束时，`sum` 为 15。工作台在浏览器内解释教学中间代码，支持定长数组、作用域、分支、循环和短路逻辑。教学模型对整数精度、数组规模和执行步数有限制，具体说明在工作台右上角。

## 原书与离线使用

公开版不含原书 PDF、页面图像或用户记录。点击任一“原书”或页码按钮，可选择自己持有的配套 648 页扫描版。文件只在当前页面内存中读取，印刷第 1 页对应 PDF 第 17 页。其他版本的页序可能不同。

网站页脚可下载完整课程单页。保存 HTML 后可在现代浏览器直接打开，脚本、字体和原书阅读器均已内嵌，离线也能计算。使用其他课程版本时，笔记与答题记录按浏览器来源分开保存。

## 开发与构建

建议 Node.js 22.12 或更高版本和 npm。

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

`npm run build` 会执行 TypeScript 检查，再生成静态网站和独立 HTML。静态网站在 `dist/`，离线文件在 `dist/offline.html`。站点使用相对资源路径和哈希路由，部署在 GitHub Pages 项目子路径时无需重写规则。

如需为个人学习生成包含本机 PDF 的单页，先完成构建，再在本机运行下列命令。输出文件应仅供本人使用，不能放进公开目录。

```sh
node scripts/offline.mjs --pdf "/path/to/your-copy.pdf" --out "tmp/offline/personal.html"
```

将 `dist/` 的公开构建内容部署至 `gh-pages` 分支根目录，保留 `.nojekyll`。发布前运行 `npm run check:release` 检查源文件和发布清单。主分支只保存源码、测试和说明。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/cover` | 龙曲线、WebGL 三维渲染与离线首屏 |
| `src/course` | 目录和页码、讲义、练习、预测题 |
| `src/lab` | 各节算法和分步状态 |
| `src/visuals` | SVG、Canvas、动画控制与交互图解 |
| `src/compiler` | 扫描、分析、类型检查、代码生成和回放 |
| `src/components` | 课程播放器、阅读器、工作台和学习工具 |
| `src/lib` | 记录校验、跨标签页合并和浏览历史 |
| `tests` | 算法、内容、动画和状态回归测试 |
| `scripts` | 离线打包、许可说明和发布检查 |

运行时第三方许可见 [THIRD_PARTY_NOTICES.txt](./THIRD_PARTY_NOTICES.txt)。

## 阅读配乐

顶栏的音符按钮打开配乐面板。点一首曲目开始循环，再点一次暂停。收起面板或切换章节不会中断播放。支持静音、音量调节和 15、30、60 分钟定时暂停。全新页面默认安静，音量和静音偏好仅保存在本机。当前标签页会记住暂停的位置。

《纸上微光》《窗边》《夜航》用 OpenAI Sound 为 CS Labs 创作，经过响度匹配和循环接缝处理。在线版只在点播时加载所选音轨。离线 HTML 包含三首曲目，断网也能播放。构建时根据 src/reading-tracks.json 校验音轨内容。
