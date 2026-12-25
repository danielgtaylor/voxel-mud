import AppKit
import WebKit
import UniformTypeIdentifiers

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
  WKScriptMessageHandlerWithReply, NSWindowDelegate {
  let smoke = CommandLine.arguments.contains("--smoke")
  let page = Bundle.main.url(forResource: "KitStudio", withExtension: "html")!
  var recovery = Recovery()
  var web: WKWebView!
  var window: NSWindow!
  var checking = false
  var asking = false
  var stopped = false
  var attempt = 0
  var quitTimer: Timer?

  func applicationDidFinishLaunching(_ notification: Notification) {
    let config = WKWebViewConfiguration()
    if smoke { config.websiteDataStore = .nonPersistent() }
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "saveFile")
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 960, height: 680),
      styleMask: [.titled, .resizable, .closable, .miniaturizable], backing: .buffered, defer: false)
    window.delegate = self
    window.contentView = web
    window.title = "KitStudio"
    window.minSize = NSSize(width: 360, height: 480)
    window.center()
    if smoke {
      DispatchQueue.main.asyncAfter(deadline: .now() + 20) { exit(1) }
    } else {
      let bar = NSMenu()
      let menu = NSMenu(title: "KitStudio")
      menu.addItem(withTitle: "Quit KitStudio", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
      bar.addItem(withTitle: "", action: nil, keyEquivalent: "").submenu = menu
      // Text fields need these for the usual shortcuts. The page handles undo.
      let edit = NSMenu(title: "Edit")
      edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
      edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
      edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
      edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
      bar.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
      NSApp.mainMenu = bar
      window.makeKeyAndOrderFront(nil)
      NSApp.activate(ignoringOtherApps: true)
    }
    web.loadFileURL(page, allowingReadAccessTo: page)
  }

  func windowShouldClose(_ sender: NSWindow) -> Bool {
    NSApp.terminate(nil)
    return false
  }

  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    guard !checking else { return .terminateLater }
    // The page has already stopped, so there is nothing left to flush.
    if asking { return .terminateNow }
    checking = true
    stopped = false
    attempt += 1
    let current = attempt
    // An unresponsive page never answers. Ask instead of waiting forever. The
    // common modes keep the timer running while AppKit waits for the reply.
    let timer = Timer(timeInterval: 5, target: self, selector: #selector(saveTimedOut),
      userInfo: nil, repeats: false)
    quitTimer = timer
    RunLoop.main.add(timer, forMode: .common)
    web.evaluateJavaScript("window.flushDraft()") { value, _ in
      // An answer to an earlier attempt says nothing about later edits.
      if current == self.attempt { self.finishQuit(saved: value as? Bool == true) }
    }
    return .terminateLater
  }

  @objc func saveTimedOut() { finishQuit(saved: false) }

  func finishQuit(saved: Bool) {
    guard let timer = quitTimer else { return }
    timer.invalidate()
    quitTimer = nil
    var quit = saved
    if !saved {
      let alert = NSAlert()
      alert.messageText = "Your last changes may not be saved."
      alert.addButton(withTitle: "Keep editing")
      alert.addButton(withTitle: "Quit anyway")
      quit = alert.runModal() == .alertSecondButtonReturn
    }
    checking = false
    NSApp.reply(toApplicationShouldTerminate: quit)
    // Keep editing needs a live page. Reloading restores the last saved draft.
    if !quit && stopped { recover() }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    if smoke { exit(1) }
    if checking { stopped = true } else if !asking { recover() }
  }

  func recover() {
    stopped = false
    if recovery.shouldReload() {
      web.loadFileURL(page, allowingReadAccessTo: page)
      return
    }
    asking = true
    let alert = NSAlert()
    alert.messageText = "KitStudio stopped three times in a minute."
    alert.addButton(withTitle: "Reload")
    alert.addButton(withTitle: "Quit")
    alert.beginSheetModal(for: window) { response in
      if response == .alertFirstButtonReturn {
        self.asking = false
        self.recovery.reset()
        self.web.loadFileURL(self.page, allowingReadAccessTo: self.page)
      } else {
        NSApp.terminate(nil)
      }
    }
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    decisionHandler(action.request.url == page ? .allow : .cancel)
  }

  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.json]
    panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping (Any?, String?) -> Void) {
    guard !smoke, message.frameInfo.isMainFrame, web.url == page,
      let body = message.body as? [String: String], let name = body["name"],
      let payload = body["data"], let data = Data(base64Encoded: payload),
      name == "KitStudio.svg" || name == "KitStudio.json"
    else { replyHandler(nil, "Unavailable"); return }
    let save = NSSavePanel()
    save.allowedContentTypes = name.hasSuffix(".svg") ? [.svg] : [.json]
    save.nameFieldStringValue = name
    save.beginSheetModal(for: window) { result in
      guard result == .OK, let url = save.url else { replyHandler(false, nil); return }
      do {
        try data.write(to: url, options: .atomic)
        replyHandler(true, nil)
      } catch { replyHandler(nil, "Unable to save") }
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard smoke else { return }
    webView.evaluateJavaScript("""
      (() => {
        const scene = document.querySelector('#art').innerHTML
        const slider = document.querySelector('input[type=range]')
        slider.value = '7'
        slider.dispatchEvent(new Event('input'))
        slider.dispatchEvent(new Event('change'))
        if (scene === document.querySelector('#art').innerHTML) return false
        document.querySelector('#undo').click()
        return scene.length > 100 && scene === document.querySelector('#art').innerHTML
      })()
      """) { value, _ in
        print("WebKit edit and undo", value ?? "failed")
        exit(value as? Bool == true ? 0 : 1)
      }
  }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(delegate.smoke ? .prohibited : .regular)
app.run()
