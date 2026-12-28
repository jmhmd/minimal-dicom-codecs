// Opens a page in Safari's engine, without a window, and prints what it sends to webkit.messageHandlers.done.   swift scripts/webkit.swift URL
import WebKit

final class Page: NSObject, WKScriptMessageHandler {
  func userContentController(_: WKUserContentController, didReceive message: WKScriptMessage) {
    print(message.body)
    exit(0)
  }
}
let settings = WKWebViewConfiguration()
settings.userContentController.add(Page(), name: "done")
let view = WKWebView(frame: .zero, configuration: settings)
view.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
RunLoop.main.run(until: Date(timeIntervalSinceNow: 60))
print("not finished after a minute")
exit(1)
