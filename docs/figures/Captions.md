# Project SIBYL v1.0 · V3 dual-stream GRU

## English caption

**Figure 1. Audiovisual estimation of perceived acting intensity in Project SIBYL.** (A) Facial motion and voice descriptors are extracted over a 3.2 s sliding window. (B) Two independent gated recurrent units (GRUs) process 16 aligned time steps of 200 ms each. The heatmaps show standardized features, with time increasing from left to right. (C) The final and time-averaged hidden states of both streams, the mean of their elementwise products, and 23 window statistics form a 103-dimensional vector. (D) A linear readout estimates acting intensity on a 1–5 scale. The dashed and solid lines show the raw and exponentially smoothed estimates, respectively. A separate piecewise-linear function maps the smoothed estimate to a fictional display index. This index has no validated interpretation as a measure of criminal intent or risk.

## 中文图注

**图 1　Project SIBYL 的音画表演强度估计模型。**（A）从 3.2 秒滑动窗口中提取面部动作和声音特征。（B）将两路观测对齐为 16 个时间步，每步 200 毫秒，分别输入两个独立的门控循环单元（GRU）。热图按列展示各时间步的标准化特征，时间从左向右递增。（C）拼接两路末状态、各路状态的时间均值、两路状态逐元素乘积的时间均值和 23 维窗口统计量，形成 103 维特征向量。（D）线性读出层估计 1–5 分的表演强度。虚线和实线分别表示平滑前后的估计值。独立的分段线性函数将平滑后的评分映射为虚构显示指数。该指数不能用于判断犯罪倾向或现实风险。

## Data and attribution / 数据与署名

The waveform envelope, input matrices and example predictions use one acted speech sample from RAVDESS. The face drawing is schematic. The example was part of the training data and illustrates inference only. It provides no independent evaluation of accuracy.

声音包络、输入矩阵与预测曲线由同一条 RAVDESS 表演样本生成。人脸图为示意图。该示例来自训练数据，仅用于说明推理流程，不能用来评价泛化性能。

- [RAVDESS](https://doi.org/10.5281/zenodo.1188976), Steven R. Livingstone and Frank A. Russo (2018), audio 03-01-03-01-01-01-01.wav.
- [RAVDESS Facial Landmark Tracking](https://doi.org/10.5281/zenodo.3255102), Riley Swanson, Steven R. Livingstone and Frank A. Russo (2019), landmarks 01-01-03-01-01-01-01.csv.
- [Original rating study](https://doi.org/10.1371/journal.pone.0196391). The target is the mean audiovisual intensity rating assigned by human observers.
- Adaptations include an amplitude envelope, standardized feature matrices and V3 predictions. Keep the source attribution and [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) terms with these figures. See [project credits](https://github.com/KuristNiaS/Project-SIBYL/blob/v1.0/CREDITS.md).

## Technical notes / 技术说明

The matrices use the last 3.2 s of the clip. Each column is one time step and rows are features. The dimension labels use the model convention of time steps × features. Input z-scores are clipped to ±3. The summary features use a square-root transform before standardization. The intensity traces show consecutive valid joint predictions between 1.5 and 3.1 s at 10 Hz. The display plot uses the default scale, with acting intensity on the horizontal axis and the fictional index on the vertical axis.

图中矩阵来自样本末尾 3.2 秒，横向为时间，纵向为特征。尺寸标注采用模型输入约定，即时间步数 × 特征数。标准分截断至 ±3，窗口统计量先开平方再标准化。强度曲线取样本 1.5–3.1 秒间以 10 Hz 回放得到的有效双路估计。默认显示映射的横轴是表演强度，纵轴是虚构指数。模型的 2,840 个可训练参数仅包括两个 GRU 及线性读出层。

[Model implementation](https://github.com/KuristNiaS/Project-SIBYL/blob/v1.0/web/gru.js) · [Temporal features](https://github.com/KuristNiaS/Project-SIBYL/blob/v1.0/web/sequence.js) · [Display mapping](https://github.com/KuristNiaS/Project-SIBYL/blob/v1.0/web/scene.js)

The PDF and SVG figures are designed for a two-column span of approximately 180 mm. PNG files are exported at 600 dpi. SVG files retain editable text.
