# 安装 EPhone 微信连接

这套小程序跑在你自己选择的地方。EPhone 项目提供代码，你负责自己的账号。安装完用微信扫码，就能在微信的 ClawBot 会话（微信自己的机器人聊天窗口）里和 EPhone 角色聊。

先在 EPhone 桌面打开「微信连接」，选角色并下载连接文件。文件包括 EPhone 已经组装好的角色提示词（告诉模型怎么扮演角色的文字）、已有的文字上下文及模型设置。文件还含模型密钥（让程序能向你原来配置的模型发请求的一串字符）。请只上传到你自己安装的程序里。角色或模型配置变更后，在 EPhone 重新下载文件再上传。文件导出过程不会请求模型。微信里的连续对话保存在这套程序里。

## 只有一部手机

1. 打开[安装到 Cloudflare](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fwq70%2Fxinyuan330%2Ftree%2Fcodex%252Fwechat-connect%2Fwechat-connect)。Cloudflare 是帮你在网上运行程序的网站。它会请你登录 Cloudflare 和 GitHub。GitHub 是放代码的网站。请用自己的账号。
2. 在安装页面填写 `EPHONE_SETUP_PASSWORD`，这是你给自己设的管理密码，至少 20 个字符。记下它。Cloudflare 安装完成会给你一个以 `workers.dev` 结尾的网址，点开它，输入管理密码。
3. 上传刚才从 EPhone 下载的连接文件。点「显示微信绑定码」。只有同一部手机时，先截图，再打开微信「扫一扫」，从相册选这张截图。如果微信提示输入数字，就回到绑定网页填写。
4. 看到「微信已连接」后，到微信的 ClawBot 会话发消息。安装网页可以关闭。请在自己的 Cloudflare 账号内查看用量和账单。

你也可以把这个文件夹上传到自己在 GitHub 创建的代码仓库，再去 Cloudflare 的 Workers 安装页面选「连接 GitHub」，选中这个仓库后部署。不要把角色连接文件或管理密码上传到 GitHub。

## 有电脑，用命令安装到网上

也可以用前一节的按钮。若想用命令，先安装 Node.js（让电脑可以运行这份程序的工具），再用终端（可以输入命令的窗口）打开本文件夹。按顺序执行：

```sh
npm ci
npx wrangler login
npx wrangler deploy
npx wrangler secret put EPHONE_SETUP_PASSWORD
```

Wrangler 是 Cloudflare 的安装工具。最后一行会请你输入至少 20 个字符的管理密码。之后打开部署输出的网址，上传连接文件并完成扫码。电脑可以关机。

## 安卓本机或自己的电脑上运行

Termux 是安卓上的命令窗口。安卓安装 Termux 后，先打开它，输入：

```sh
pkg install nodejs git
```

在电脑上只需预先安装 Node.js 和 Git（下载代码的工具）。然后在这台设备上执行：

```sh
git clone -b codex/wechat-connect --single-branch https://github.com/wq70/xinyuan330.git ephone-wechat
cd ephone-wechat/wechat-connect
npm ci
npm start
```

窗口会显示这台设备自己的管理网址和管理密码。用**同一台设备**的浏览器打开网址，输入密码、上传角色连接文件，再用微信扫码。这条路线用不到 Cloudflare。聊天期间程序要运行。安卓部分机型锁屏或切应用会暂停或关闭 Termux。

## 目前覆盖的范围

- 微信使用官方 ClawBot 私聊。
- 文字聊天用 EPhone 导出的现有提示词和模型请求格式。模型分成多条回复时按条发回。需要 EPhone 界面执行的卡片和其他动作暂时不发送。
- 程序只接收扫码账号发进来的文字。解绑时管理页会清除程序中的角色文件、微信授权和微信对话。
- 独立程序可脱离 EPhone 网页安装。网页导出是 EPhone 项目里的新入口。仓库的自动测试使用模拟的微信和模型接口；部署到个人账号后，需要用自己的 iPhone 或安卓验证扫码和收发。
