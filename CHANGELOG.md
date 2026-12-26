# 更新日志

## StealthType v0.6.2 · Windows 桌面练习与多机同步

**第一次使用**　只需下载 [stealth-type-monitor.exe](https://github.com/GZ2z2z/stealth-type/releases/download/v0.6.2/stealth-type-monitor.exe)，打开「练习」即可开始。桌面版支持离线使用，无需 VS Code。

### 桌面练习

- 练习页同时显示当前行和下一行，完整保留汉字与拼音。可切换浅色、深色、半透明双手和指法提示。
- 16 套词库共 7,080 条内容，覆盖中文拼音、英文、数字、符号、左右 Shift 和混打。热力图与平均延迟帮助定位弱项。
- 总览键帽跟随实体按键下压和回弹。商店可先试玩烟花、水波等五种特效，重启后保留选择。
- 成长、成就和商店各有独立入口。八个段位配七场综合考试，每一场都要同时满足速度和一次准确率要求。
- 关闭窗口会退出桌面程序。再次打开后会补录扩展产生的离线练习。

### 同步与升级

- 自建 Windows 服务通过 SSH 隧道连接。首次同步从本地日志补回尚未排队的旧记录，后续按事件 ID 去重。
- 开启自动同步后，桌面端可以在启动、练习结束和每分钟同步。成长重置有独立的起算时间，旧成绩不会重新激活已重置的奖励。
- **升级前请先备份。** 已有同步环境请先更新服务端，再更新所有客户端。不要使用「清空历史」来重置段位。
- 可选的 VS Code 扩展已内嵌桌面程序，修正了长行后半段的对齐和覆盖问题。

### 下载选择

| 文件 | 用途 |
| --- | --- |
| `stealth-type-monitor.exe` | Windows x64 桌面程序，普通用户下载这一项即可 |
| `stealth-type-sync-win32-x64-0.6.2.zip` | 自建同步套件，含服务端、安装脚本、SSH 隧道脚本和部署说明 |
| `stealth-type-server.exe` | 单独更新已有的 Windows 同步服务 |
| `stealth-type-win32-x64-0.6.2.vsix` | 可选的 VS Code 扩展 |
| `SHA256SUMS.txt` | 校验上面四个文件 |

[桌面界面与使用说明](https://github.com/GZ2z2z/stealth-type/blob/v0.6.2/README.md) · [部署指南](https://github.com/GZ2z2z/stealth-type/blob/v0.6.2/sync-server/deploy/README.md) · [与上版比较](https://github.com/GZ2z2z/stealth-type/compare/v0.5.0...v0.6.2)

## [v0.5.0](https://github.com/GZ2z2z/stealth-type/releases/tag/v0.5.0)

新增独立桌面练习工作台、3D 双手和指法引导，统一桌面端与扩展的词库校验。
