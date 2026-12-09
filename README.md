# Theme Shelf

Keep one Claude Code desktop theme on at a time, and switch between them without starting a new session.

![Theme Shelf: the Themes list above the prompt and the Browse pane](docs/preview.png)

- **Themes ▾** above the prompt lists the theme plugins you have installed. Pick one, and every other theme plugin is turned off and the one you picked comes up in the same session, usually within 10 to 30 seconds. **Off** turns them all off.
- **Remove** in the same list: tick the themes you no longer want, and **Yes** uninstalls them with their saved settings. Nothing goes before that Yes, and a theme removed can be installed again later (Browse lists most of them). Terminal themes are listed too, and a marketplace left with nothing installed from it goes with them, so its name is free again (never Anthropic's, or a folder on your computer).
- **Browse** opens a pane with the desktop themes listed on [buildwithclaude.com/themes](https://buildwithclaude.com/themes): previews, search, an **Installed** filter, and an **Install** button that says whose code it installs and asks before it does anything. While it asks, the pane shows that theme alone; **Cancel** or **‹ Back** brings the list back on the same page. A theme you have already shows **Use** instead. Two authors sometimes give their marketplaces one name, and a computer holds only one marketplace of a name: the question says so, and when nothing is installed from the other one, **Replace and install** takes that one away first.
- **All**, **Desktop** and **Terminal** at the top of the pane: every theme, or one kind. Terminal themes are colors for Claude Code in a terminal rather than for this app, marked *terminal* on their cards. **Install** works the same way and turns no desktop theme off; then start `claude` in a terminal and pick the theme with `/theme`. A theme its author installs by hand (copying a file into `~/.claude/themes`, for one) says so and links to its repo instead.
- Ten themes a page. If the Browse pane snaps back while you scroll it, click its scroll bar once: the desktop app keeps the button you last pressed in view, and that click lets go of it. The shelf also lets go by itself at your first scroll after a press.
- **Marketplace ↗** opens [buildwithclaude.com](https://buildwithclaude.com) in your browser, for everything else the site lists.
- `/theme-shelf` opens the pane too.

## Install

```
/plugin marketplace add guinea19820623-star/theme-shelf
/plugin install theme-shelf@theme-shelf
```

## How the switch works

Claude Code Desktop has no `/reload-plugins` for a running session, but it reloads a session's plugins a few seconds after an installed plugin changes. Installing a plugin that is already installed changes its install record and turns it on. So a switch is:

1. `claude plugin disable` for every other theme plugin,
2. `claude plugin install` for the one you picked (same version; its settings are kept),
3. the app reloads the session's plugins, and the theme you picked draws itself as it does when a session starts.

**Off** disables every theme plugin and installs Theme Shelf itself again, for the same reload. Picking the theme that is already on turns it off and on again, to draw it afresh. Each switch reads what is on first, so a theme another session turned on is turned off too. Nothing needs the themes' cooperation: no theme has to offer a command for this.

A theme plugin is one the catalog lists, or one whose hooks call `theme.set`. For a theme of several scenes (such as Anthropic's Theme Examples), **Use** on a scene runs that theme's own command, such as `/custom-theme koi-mosaic`, once the plugin is on and its command is listed.

## Previews

The app draws no picture from another address, so the pane draws each preview from its own bytes: an SVG as it is, a small PNG, GIF or JPEG as it is (a small GIF keeps moving), and a bigger PNG or GIF as a still thumbnail of its first frame, made in the plugin itself. **Preview ↗** on a card opens the full picture.

## What it runs

- `claude plugin list`, `disable` and `install` for the switch, `uninstall` for **Remove**, and for **Install** also `claude plugin marketplace add`, as the theme's catalog entry lists them. A theme is someone else's code: look at its repository first (the card links to it).
- An entry is offered only when its install steps hold nothing but a marketplace source, a plugin id or a scene name; a scene command runs only when the theme's own plugin lists it.
- Network: the catalog (buildwithclaude.com's public `themes.json`, read again each time Browse opens and once a day, and kept for offline use) and the previews of the cards you look at.
- It never calls the model and never reads your conversation or your files. A short log of the last 200 steps is kept in the plugin's own store, for when a switch does not happen.
- A theme loaded as a dev mod or with `--plugin-dir` is not an installed plugin: the shelf cannot turn it off, and the session that loads it keeps drawing it.
- A switcher that draws themes itself, such as VibeSwitch or Backdrop Picker, counts as a theme here: picking another theme turns it off, and picking it turns it back on.

Tested in the Claude desktop app on Windows 11.

---

## 中文說明

讓 Claude Code 桌面版一次只開一個主題，而且在同一個對話裡切換，不必開新對話。

- 輸入框上方的 **Themes ▾**：列出已安裝的主題外掛，點一個就停用其他主題、換上它（通常 10～30 秒），**Off** 全部關掉。
- 同一排的 **Remove**：勾選要下架的主題，按 **Yes** 才移除（連同它存的設定），之後想要可以再裝回來（大多數在 Browse 裡找得到）。終端機主題也列在這裡；移除後如果某個市集裡已經沒有任何外掛，會一起撤掉它的登記，名字空出來給別人（Anthropic 官方的和電腦裡的資料夾不會動）。
- **Browse**：打開側邊面板，看 buildwithclaude.com 上的桌面主題（預覽、搜尋、只看已安裝），**Install** 會先說明要安裝誰的程式碼，確認後才安裝；詢問時面板只顯示這個主題，按 **Cancel** 或 **‹ Back** 回到原本那一頁；已經有的主題顯示 **Use**。不同作者有時把市集取成同一個名字，而一台電腦同名的市集只能登記一個：安裝前會先說明，如果另一個市集裡沒有裝任何東西，可以按 **Replace and install** 先撤掉它再安裝。
- 面板上方的 **All／Desktop／Terminal**：全部、桌面或終端機主題。終端機主題的卡片標著 *terminal*，換的是在終端機裡跑的 Claude Code 的顏色，不是這個 app。**Install** 一樣先問再裝，而且不會關掉桌面主題；裝好後在終端機啟動 `claude`，用 `/theme` 選它。作者要手動安裝的（例如把檔案複製到 `~/.claude/themes`）會註明，並連到它的倉庫。
- 一頁 10 個。如果 Browse 面板滑動時會彈回去，請點一下旁邊的捲動條：桌面版會把剛按過的按鈕留在畫面裡，點一下捲動條就會放開。按過按鈕後第一次滑動時，書架也會自己放開。
- **Marketplace ↗**：用瀏覽器打開 buildwithclaude.com。
- 輸入 `/theme-shelf` 也能打開面板。

原理：桌面版不能在對話中 `/reload-plugins`，但只要某個外掛的安裝內容改變，app 幾秒後就會重新載入這個對話的外掛；對已安裝的主題再安裝一次（版本不變、設定保留）就會觸發，而且會順便啟用它。

預覽：app 不畫外部網址的圖，所以外掛自己把預覽圖抓下來：SVG 和小張圖照原樣（小張 GIF 會動），大張的 PNG、GIF 由外掛自己縮成第一格的靜態小圖；卡片上的 **Preview ↗** 可以看原圖。

每次切換前會先重新讀一次開著哪些主題，別的對話開的主題也會一起關掉。用開發模式（dev mod、--plugin-dir）載入的主題不是安裝的外掛，書架關不掉它，那個對話會一直畫它。

它會執行的只有 `claude plugin` 的 list、disable、install、uninstall、marketplace add；不呼叫模型，不讀對話或檔案。

## License

MIT
