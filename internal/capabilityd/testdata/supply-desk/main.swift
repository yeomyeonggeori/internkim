import AppKit

let receiptNumber = CommandLine.arguments[1]
let orderPath = CommandLine.arguments[2]

final class SupplyDesk: NSObject, NSApplicationDelegate {
    private let window = NSWindow(contentRect: NSRect(x: 80, y: 80, width: 460, height: 360), styleMask: [.titled, .closable], backing: .buffered, defer: false)
    private let stack = NSStackView()
    private var chosen = ""

    func applicationDidFinishLaunching(_ notification: Notification) {
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        window.title = "비품 주문"
        window.contentView = stack
        show([label("필요한 비품의 재고를 조회하세요."), button("재고 조회", #selector(lookUp))])
        window.orderBack(nil)
    }

    @objc private func lookUp() {
        showLater(after: 1.5) { [self] in
            [label("주문할 비품을 고르세요.")] + ["A4 용지 80g", "A4 용지 75g", "스테이플러 심"].map { button($0 + " 담기", #selector(choose(_:))) }
        }
    }

    @objc private func choose(_ sender: NSButton) {
        chosen = sender.title.replacingOccurrences(of: " 담기", with: "")
        showLater(after: 1.2) { [self] in [label(chosen + " 1상자를 주문할까요?"), button("주문 확정", #selector(confirm)), button("처음으로", #selector(startOver))] }
    }

    @objc private func confirm() {
        try? chosen.write(toFile: orderPath, atomically: true, encoding: .utf8)
        showLater(after: 1.0) { [self] in [label("주문이 접수되었습니다. 접수 번호 " + receiptNumber)] }
    }

    @objc private func startOver() {
        show([label("필요한 비품의 재고를 조회하세요."), button("재고 조회", #selector(lookUp))])
    }

    private func showLater(after seconds: Double, _ views: @escaping () -> [NSView]) {
        show([label("불러오는 중…")])
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { self.show(views()) }
    }

    private func show(_ views: [NSView]) {
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
        views.forEach(stack.addArrangedSubview)
    }

    private func label(_ text: String) -> NSTextField { NSTextField(labelWithString: text) }

    private func button(_ title: String, _ action: Selector) -> NSButton { NSButton(title: title, target: self, action: action) }
}

let application = NSApplication.shared
let desk = SupplyDesk()
application.delegate = desk
application.setActivationPolicy(.regular)
application.run()
