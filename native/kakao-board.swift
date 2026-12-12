// Reads the board posts of a KakaoTalk chat room for the price collector
// (src/kakao-collector.mjs). Merchants post their daily price notice to the
// room's board (톡게시판). KakaoTalk has no API for this, so the helper works on
// the Mac app's own windows through the macOS Accessibility API: it opens the
// room from the chat list, opens the room's board with the menu bar item
// 채팅 > 톡게시판, copies the newest posts, and closes the windows it opened.
//
//   KakaoAX board "<room name>"   prints {"room": …, "posts": [{"header": …, "text": …}]}
//   KakaoAX check                 prints what the helper can currently reach
//
// The helper sends KakaoTalk one Return key press to open the room and never
// types text. A failure is reported on stderr with exit code 1. Two side
// effects are unavoidable. Opening a room marks its unread messages as read.
// The board menu item works only while KakaoTalk is the frontmost app, so
// KakaoTalk comes to the front for a second or two and the previous app is
// brought back afterwards.

import AppKit
import ApplicationServices

let kakaoBundleId = "com.kakao.KakaoTalkMac"
struct HelperError: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

func printJSON(_ object: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    print(String(data: data, encoding: .utf8)!)
}

// MARK: Accessibility reading

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: AnyObject?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func string(_ element: AXUIElement, _ name: String) -> String {
    (attribute(element, name) as? String) ?? ""
}

func role(_ element: AXUIElement) -> String { string(element, kAXRoleAttribute) }

func children(_ element: AXUIElement) -> [AXUIElement] {
    (attribute(element, kAXChildrenAttribute) as? [AXUIElement]) ?? []
}

// Title, value and description: KakaoTalk puts visible text in any of the three.
func label(_ element: AXUIElement) -> String {
    [string(element, kAXTitleAttribute), string(element, kAXValueAttribute), string(element, kAXDescriptionAttribute)]
        .first { !$0.isEmpty } ?? ""
}

// Every element under root in reading order, root excluded.
func descendants(_ root: AXUIElement, maxDepth: Int = 12) -> [AXUIElement] {
    var found: [AXUIElement] = []
    func visit(_ element: AXUIElement, _ depth: Int) {
        for child in children(element) {
            found.append(child)
            if depth < maxDepth { visit(child, depth + 1) }
        }
    }
    visit(root, 1)
    return found
}

func waitUntil(_ seconds: Double, _ condition: () -> Bool) -> Bool {
    let deadline = Date().addingTimeInterval(seconds)
    while Date() < deadline {
        if condition() { return true }
        Thread.sleep(forTimeInterval: 0.1)
    }
    return condition()
}

func screenIsLocked() -> Bool {
    let session = CGSessionCopyCurrentDictionary() as? [String: Any]
    return (session?["CGSSessionScreenIsLocked"] as? Bool) ?? false
}

// MARK: Acting on KakaoTalk

func press(_ element: AXUIElement) {
    AXUIElementPerformAction(element, kAXPressAction as CFString)
}

struct Kakao {
    let app: NSRunningApplication
    let element: AXUIElement

    var windows: [AXUIElement] {
        ((attribute(element, kAXWindowsAttribute) as? [AXUIElement]) ?? []).filter { role($0) == kAXWindowRole }
    }

    func window(titled title: String) -> AXUIElement? {
        windows.first { string($0, kAXTitleAttribute) == title }
    }

    // The window with the friends and chats tabs. It exists only while logged in.
    var mainWindow: AXUIElement? {
        windows.first { window in descendants(window, maxDepth: 2).contains { string($0, kAXIdentifierAttribute) == "chatrooms" } }
    }

    var loginWindow: AXUIElement? { window(titled: "로그인") }

    // The board window has no title and shows the room's name at its top.
    func boardWindow(of room: String) -> AXUIElement? {
        windows.first { window in
            string(window, kAXTitleAttribute).isEmpty && children(window).contains { role($0) == kAXStaticTextRole && label($0) == room }
        }
    }

    // The menu bar item 채팅 > 톡게시판. The 채팅 menu exists only while a chat
    // room is KakaoTalk's main window.
    var boardMenuItem: AXUIElement? {
        guard let menuBar = attribute(element, kAXMenuBarAttribute) else { return nil }
        let chatMenu = children(menuBar as! AXUIElement).first { string($0, kAXTitleAttribute) == "채팅" }
        return chatMenu.flatMap { descendants($0, maxDepth: 2).first { string($0, kAXTitleAttribute) == "톡게시판" } }
    }

    // A key press delivered to KakaoTalk only.
    func pressKey(_ keyCode: CGKeyCode) {
        for keyDown in [true, false] {
            guard let event = CGEvent(keyboardEventSource: nil, virtualKey: keyCode, keyDown: keyDown) else { return }
            event.postToPid(app.processIdentifier)
            Thread.sleep(forTimeInterval: 0.05)
        }
    }
}

let returnKey: CGKeyCode = 36

func connectKakao() throws -> Kakao {
    guard AXIsProcessTrusted() else {
        // Makes macOS list the calling app under Privacy & Security > Accessibility.
        _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
        throw HelperError("손쉬운 사용 권한이 없습니다. 시스템 설정 > 개인정보 보호 및 보안 > 손쉬운 사용에서 이 수집기를 실행하는 앱(터미널 또는 node)을 켜 주세요.")
    }
    guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: kakaoBundleId).first else {
        throw HelperError("카카오톡이 실행 중이 아닙니다. 카카오톡을 켜고 로그인해 주세요.")
    }
    return Kakao(app: app, element: AXUIElementCreateApplication(app.processIdentifier))
}

// KakaoTalk keeps running in the menu bar after its main window is closed.
// Its menu bar item "열기" brings the window back.
func mainWindow(of kakao: Kakao) throws -> AXUIElement {
    if let window = kakao.mainWindow { return window }
    if kakao.loginWindow == nil {
        let showItem = descendants(kakao.element, maxDepth: 5).first { string($0, kAXIdentifierAttribute) == "showFirstWindow:" }
        if let showItem { press(showItem) }
        _ = waitUntil(5) { kakao.mainWindow != nil || kakao.loginWindow != nil }
    }
    if let window = kakao.mainWindow { return window }
    if kakao.loginWindow != nil { throw HelperError("카카오톡이 로그아웃 상태입니다. 카카오톡에 로그인해 주세요.") }
    throw HelperError(screenIsLocked()
        ? "화면이 잠겨 있어 카카오톡 창을 읽지 못했습니다."
        : "카카오톡 메인 창을 찾지 못했습니다. 카카오톡이 잠금 모드인지 확인해 주세요.")
}

// The chat list row of a room. A row reads "<room name> <members> <time>".
func chatRow(named room: String, in mainWindow: AXUIElement) -> (table: AXUIElement, row: AXUIElement)? {
    if let chatsTab = descendants(mainWindow, maxDepth: 2).first(where: { string($0, kAXIdentifierAttribute) == "chatrooms" }) {
        press(chatsTab)
        Thread.sleep(forTimeInterval: 0.4)
    }
    for table in descendants(mainWindow, maxDepth: 4) where role(table) == kAXTableRole {
        let rows = (attribute(table, kAXRowsAttribute) as? [AXUIElement]) ?? []
        let row = rows.first { row in descendants(row, maxDepth: 3).contains { label($0).hasPrefix(room) } }
        if let row { return (table, row) }
    }
    return nil
}

// Opens the room's own window: selects its chat list row and presses Return.
// This works wherever the row sits in the list, with no scrolling.
func openRoom(_ room: String, kakao: Kakao) throws -> (window: AXUIElement, openedHere: Bool) {
    if let window = kakao.window(titled: room) { return (window, false) }
    let main = try mainWindow(of: kakao)
    guard let (table, row) = chatRow(named: room, in: main) else {
        throw HelperError("카카오톡 채팅 목록에서 '\(room)' 방을 찾지 못했습니다. 방 이름이 바뀌었는지 확인해 주세요.")
    }
    AXUIElementSetAttributeValue(table, kAXSelectedRowsAttribute as CFString, [row] as CFArray)
    AXUIElementSetAttributeValue(table, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    Thread.sleep(forTimeInterval: 0.3)
    kakao.pressKey(returnKey)
    guard waitUntil(6, { kakao.window(titled: room) != nil }), let window = kakao.window(titled: room) else {
        throw HelperError("'\(room)' 방 창을 열지 못했습니다.")
    }
    return (window, true)
}

func closeWindow(_ window: AXUIElement) {
    if let closeButton = attribute(window, kAXCloseButtonAttribute) { press(closeButton as! AXUIElement) }
}

// While KakaoTalk is in front, keys the user types land in the chat room. The
// helper therefore takes the front only after the keyboard has been quiet.
func waitForQuietKeyboard() throws {
    let quiet = waitUntil(30) {
        CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown) >= 2
    }
    if !quiet { throw HelperError("키보드 입력이 이어지고 있어 카카오톡을 앞으로 가져오지 않았습니다.") }
}

// Enough to cover a week of daily notices plus a few other posts.
let maxPosts = 12

// A post row holds its body and then a line such as "6시간 전 ・ t.lee".
func posts(in boardWindow: AXUIElement) -> [[String: String]] {
    guard let table = descendants(boardWindow, maxDepth: 3).first(where: { role($0) == kAXTableRole }) else { return [] }
    let rows = (attribute(table, kAXRowsAttribute) as? [AXUIElement]) ?? []
    let found = rows.compactMap { row -> [String: String]? in
        let texts = descendants(row, maxDepth: 2).filter { role($0) == kAXStaticTextRole }.map { label($0) }
        guard texts.count >= 2, let header = texts.last, header.contains("・") else { return nil }
        return ["header": header, "text": texts[0]]
    }
    return Array(found.prefix(maxPosts))
}

func readBoard(room: String) throws -> [String: Any] {
    let kakao = try connectKakao()
    let (roomWindow, openedHere) = try openRoom(room, kakao: kakao)
    defer { if openedHere { closeWindow(roomWindow) } }
    if let staleBoard = kakao.boardWindow(of: room) { closeWindow(staleBoard) }

    try waitForQuietKeyboard()
    let previousApp = NSWorkspace.shared.frontmostApplication
    AXUIElementPerformAction(roomWindow, kAXRaiseAction as CFString)
    AXUIElementSetAttributeValue(roomWindow, kAXMainAttribute as CFString, kCFBooleanTrue)
    // Opening the app's bundle is the one way macOS lets a background tool bring an app to the front.
    if let kakaoURL = kakao.app.bundleURL { NSWorkspace.shared.open(kakaoURL) }
    defer { if let previousURL = previousApp?.bundleURL { NSWorkspace.shared.open(previousURL) } }

    let menuReady = waitUntil(5) { kakao.boardMenuItem.map { (attribute($0, kAXEnabledAttribute) as? Bool) == true } ?? false }
    guard menuReady, let boardMenuItem = kakao.boardMenuItem else {
        throw HelperError("'\(room)' 방의 톡게시판 메뉴를 쓸 수 없습니다. 카카오톡이 앞으로 나오지 못했을 수 있습니다.")
    }
    press(boardMenuItem)
    guard waitUntil(6, { kakao.boardWindow(of: room) != nil }), let board = kakao.boardWindow(of: room) else {
        throw HelperError("'\(room)' 방의 톡게시판을 열지 못했습니다.")
    }
    defer { closeWindow(board) }
    // The posts arrive a moment after the window opens. A board can be empty.
    var found: [[String: String]] = []
    _ = waitUntil(4) {
        found = posts(in: board)
        return !found.isEmpty
    }
    return ["room": room, "posts": found]
}

func check() -> [String: Any] {
    let trusted = AXIsProcessTrusted()
    let app = NSRunningApplication.runningApplications(withBundleIdentifier: kakaoBundleId).first
    var loggedIn = false
    if trusted, let app {
        let kakao = Kakao(app: app, element: AXUIElementCreateApplication(app.processIdentifier))
        loggedIn = kakao.mainWindow != nil || (kakao.loginWindow == nil && !kakao.windows.isEmpty)
    }
    return ["trusted": trusted, "running": app != nil, "loggedIn": loggedIn, "screenLocked": screenIsLocked()]
}

let usage = "사용법: KakaoAX <board \"<방 이름>\" | check>"
let arguments = Array(CommandLine.arguments.dropFirst())
do {
    if arguments.first == "board", arguments.count == 2 {
        printJSON(try readBoard(room: arguments[1]))
    } else if arguments == ["check"] {
        printJSON(check())
    } else {
        throw HelperError(usage)
    }
} catch let error as HelperError {
    FileHandle.standardError.write((error.message + "\n").data(using: .utf8)!)
    exit(1)
}
