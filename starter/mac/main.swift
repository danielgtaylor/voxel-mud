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
    checking = true
    web.evaluateJavaScript("window.flushDraft()") { value, _ in
      let saved = value as? Bool == true
      let alert = NSAlert()
      alert.messageText = "Your last changes may not be saved."
      alert.addButton(withTitle: "Keep editing")
      alert.addButton(withTitle: "Quit anyway")
      let quit = saved || alert.runModal() == .alertSecondButtonReturn
      self.checking = false
      sender.reply(toApplicationShouldTerminate: quit)
    }
    return .terminateLater
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    if smoke { exit(1) }
    guard !checking && !asking else { return }
    if recovery.shouldReload() {
      webView.loadFileURL(page, allowingReadAccessTo: page)
      return
    }
    asking = true
    let alert = NSAlert()
    alert.messageText = "KitStudio stopped three times in a minute."
    alert.addButton(withTitle: "Reload")
    alert.addButton(withTitle: "Quit")
    alert.beginSheetModal(for: window) { response in
      self.asking = false
      if response == .alertFirstButtonReturn {
        self.recovery.reset()
        webView.loadFileURL(self.page, allowingReadAccessTo: self.page)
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
