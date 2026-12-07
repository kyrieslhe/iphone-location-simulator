# Simulocation

在 3D 地球或街道地图上选点、绘线，并通过 USB 为 iPhone 或 iPad 模拟位置。在电脑上启动本地网页即可操作，也可以先用地图预览。

*Map-based location simulation for a USB-connected iPhone or iPad. The same local browser interface runs on macOS, Windows, and Linux.*

![Simulocation 的 3D 地球工作台](docs/workbench.webp)

## 安装

安装 [Python](https://www.python.org/downloads/)（3.9 或更新版本，推荐 3.12），准备一个支持 WebGL 2 的浏览器。最新版和源码包在 [GitHub Releases](https://github.com/kyrieslhe/iphone-location-simulator/releases/latest)。

**macOS / Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install https://github.com/kyrieslhe/iphone-location-simulator/releases/download/v2.0.0/simulocation-2.0.0-py3-none-any.whl
.venv/bin/simulocation
```

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install https://github.com/kyrieslhe/iphone-location-simulator/releases/download/v2.0.0/simulocation-2.0.0-py3-none-any.whl
.\.venv\Scripts\simulocation.exe
```

浏览器会自动打开。也可以复制终端里显示的 `http://127.0.0.1:…`。无需连接手机即可选点、绘制和预览。

## 用法

- **定点**：点击地球或街道地图，切换到「USB 设备」，选好设备后点击「模拟定点」。
- **路线**：用「逐点」点击添加航点，或打开「手绘」后在地图上按住拖动。用地图的缩放和定位按钮调整视野。路线按航点顺序播放。
- **跑圈**：将地图移动到想放置跑道的位置，点击「400 米跑道」。预设会在当前街区生成一个约 400 米的标准跑道形状，可用来预览匀速跑圈或测试定位。它按地图中心生成。
- **配速**：用步行、跑步、骑行或驾车预设，也可直接输入 0.5–200 km/h。开启「循环路线」后，终点会接回起点。单次播放到终点后会保持该位置。
- **GPX**：路线可导入或导出为 GPX。导入支持一条连续轨迹或路线，最多 2,000 个航点。播放速度使用工作台设置。
- **暂停与停止**：「暂停」保持当前模拟位置。「停止」会发送恢复真实定位指令。如果 USB 已断开，重连后在设备菜单点击「恢复真实定位」。

「前往坐标」可输入精确经纬度，也可作为无 WebGL 时的备用入口。使用键盘时，可用方向键移动地图，再用「用中心点」或「添加地图中心为航点」。

## 连接设备

用 USB 连接并解锁 iPhone 或 iPad，在弹窗中选择「信任」。在设备上打开「设置 → 隐私与安全性 → 开发者模式」，随后重启确认。若开关未出现，从工作台的设备菜单选择「显示开发者模式」。[Apple 开发者模式说明](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)

| 系统 | USB 准备 |
| --- | --- |
| macOS | 使用系统自带的 USB 设备服务。 |
| Windows | 安装并启动 Apple Mobile Device Service。安装方式见 [pymobiledevice3 的 Windows 指南](https://doronz88.github.io/pymobiledevice3/master/installation/#windows)。 |
| Linux | 安装并启动 `usbmuxd`，确保当前用户有设备访问权限。以 Debian / Ubuntu 为例，可用 `sudo apt install usbmuxd`。 |

GUI 的设备目标是 **iOS / iPadOS 17.4 或更新版本**。macOS、Windows、Linux 的安装和无设备模拟由自动化测试覆盖。真实设备的 USB 和 DVT 行为仍需在相应组合上验证。旧版 macOS 命令行脚本曾在 iOS 27.2.1 的 iPhone 上测试定点成功。

如果工作台提示无法加载开发者服务，在同一 Python 环境中运行以下命令，有多台设备时加 `--udid` 选择目标。挂载过程可能需要联网。[开发者镜像命令说明](https://doronz88.github.io/pymobiledevice3/latest/cli/mounter/#auto-mount)

```sh
# macOS / Linux
.venv/bin/python -m pymobiledevice3 mounter auto-mount
```

```powershell
# Windows
.\.venv\Scripts\python.exe -m pymobiledevice3 mounter auto-mount
```

保持本地网页和 USB 连接。网页与本地服务失联约 45 秒后，服务会尝试恢复设备定位。终端正常退出也会尝试清除模拟；如果电脑或设备意外断开，可重新打开工作台手动恢复，并在手机的「地图」确认已恢复。不同 App 对模拟定位的处理取决于各自实现。

## 数据和地图

定位指令、航点和 GPX 处理都在本机完成。本地服务绑定到 `127.0.0.1`。3D 地球影像随安装包提供。街道模式会向 OpenFreeMap 请求当前可见区域的地图瓦片和字体。

地球影像来自 [NASA Blue Marble / GIBS](https://earthdata.nasa.gov/data/tools/gibs)。街道底图来自 [OpenFreeMap](https://openfreemap.org/)、[OpenMapTiles](https://openmaptiles.org/) 和 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。地图渲染使用 [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/)，所附版本为 5.24.1，第三方许可见 [MapLibre LICENSE](simulocation/web/vendor/LICENSE-maplibre.txt)。

## 从源码运行

```sh
git clone https://github.com/kyrieslhe/iphone-location-simulator.git
cd iphone-location-simulator
python3 -m venv .venv
.venv/bin/python -m pip install -e .
.venv/bin/python -m simulocation
.venv/bin/python -m unittest discover -s tests -v
```

Windows 上使用 `py -3.12` 创建环境，再用 `.\.venv\Scripts\python.exe` 执行以上 Python 命令。原有 macOS 脚本仍可用，运行 `./iphone-location.command --help` 查看命令。

本项目使用 [GPL-3.0-or-later](LICENSE) 许可证。欢迎提交 [Issue](https://github.com/kyrieslhe/iphone-location-simulator/issues) 或 Pull Request。
