# Project SIBYL · V4-A

[English](README.md) · [新版演示片（89 秒）](https://github.com/KuristNiaS/Project-SIBYL/releases/download/v1.0/Project-SIBYL-v1.0-Architecture.mp4) · [中文字幕](https://github.com/KuristNiaS/Project-SIBYL/releases/download/v1.0/Project-SIBYL-v1.0-Architecture.zh-CN.srt) · [原版演示片（63 秒）](https://github.com/KuristNiaS/Project-SIBYL/releases/download/v1.0/Project-SIBYL-v1.0.mp4) · [数据和模型](training/README.md) · [素材署名](CREDITS.md)

这是一个本地运行的科幻风格表演模拟器。面部动作和声音的变化用于驱动画面中的虚构读数，无法用于判断真实犯罪风险或心理状态。界面提供英语和日语。

## 主分支默认使用 V4-A

两路 GRU 分别估计面部和声音的表演强度，门控层学习两路评分的权重。在 **Mix** 里可以切换 V1 至 V4，双路默认开启 **Stable display**。请下载 **main** 分支体验 V4，v1.0 附件与演示片保留 V3。

在 1,437 段 RAVDESS 朗读上，按演员划分六折并使用五个种子，V3 和 V4-A 的平均绝对误差分别为 0.4140 和 0.4051（满分 5 分）。差值的配对区间含零。相邻预测变化的第 95 百分位下降约 33%。[历代对照](training/versions/README.md) · [融合结构实验](training/v4abc/README.md)

![工作台](docs/workspace.png)

演示片使用实际模型输出，按每秒 30 帧离线渲染。双人片段仅在展示时补帧，检测使用原始帧。实时预览会根据检测耗时调整分辨率，并对跟踪框进行短时运动补偿。实时预览和应用内导出的帧率取决于设备负载。

## 演示片中的 V3 双路 GRU 架构

新版演示片从 **00:24** 开始，将同一段表演拆分为面部关键点和声音波形。镜头沿着两路 GRU 推进到融合与输出，**00:46** 展示架构全景。

[![面部动作和声音分别经过两个 GRU，与窗口统计量融合为 103 维向量，再估计表演强度。](docs/figures/SIBYL-V3-ZH.png)](docs/figures/SIBYL-V3-ZH.pdf)

[矢量 PDF](docs/figures/SIBYL-V3-ZH.pdf) · [可编辑 SVG](docs/figures/SIBYL-V3-ZH.svg) · [English figure](docs/figures/SIBYL-V3-EN.png) · [图注与数据来源](docs/figures/Captions.md)

模型将最近 3.2 秒的面部动作和声音对齐为 16 个时间步，分别送入两路 GRU。80 维时序特征与 23 维窗口统计量拼接后，由单个全连接层（103 → 1）估计 1–5 分的表演强度。V2 MLP 是可单独选择的另一种模型。界面将平滑后的评分映射为虚构指数。

图中曲线取自 RAVDESS 训练集中的一段表演，仅用于展示流程。图示按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 共享。

## 在 Windows 上启动

完整解压，安装 Python 3.10 或更新版本，使用支持 WebGL 2 和 OffscreenCanvas 的新版 Chrome 或 Edge。在目录中打开 PowerShell 并执行以下命令。

```powershell
python -m pip install -r requirements.txt
python server.py
```

以后可双击 **start.cmd**。浏览器没有自动打开时，访问命令行显示的本机地址。关闭页面后在命令行按 Ctrl+C 停止服务。安装依赖后可以离线使用。

## 常用操作

- 默认进入沉浸模式，移动鼠标唤出控制条。按 **W** 打开工作台，**Esc** 返回沉浸，**Cinema** 保留播放控件。空格暂停或播放，**F** 全屏，**A** 恢复自动选脸。
- 左侧选择 **Camera** 或 **Open video**。麦克风单独授权。暂停仍保留连接，停止摄像头才会释放设备。
- 右侧 **Mix** 可以切换输入、模型、刻度和提示音。公开版用合成音区分三个区间，默认关闭。音量默认 75%，最短间隔默认 10 秒。稳定 0.8 秒后才触发。**Stats** 中开启 **Eco** 可限制为长边 384 像素、每秒最多检测 6 次。暗光、多人或设备负载高时可能丢帧。多人共享同一条音轨。
- **Export** 从头实时合成本地视频。保持页面在前台，完成后先保存再关闭对话框。长片会占用较多内存。摄像头不支持导出。
- **Profiles** 支持按编号、名字或标签搜索，并按最近出现、名字、次数、编号排序。**Simulation** 与 **Face tracking** 均可登记和匹配，共享同一人物库。仅在获得本人同意后登记。默认关闭自动登记，识别结果可能出错。
- 本机人物库为 `data/people.sqlite3`，保存面部特征、可选名字、标签及出现记录，没有额外加密。不要共享该目录。模拟读数不会写入人物库。公开版不含动画截图、参考图库、原声或真实人物档案。
