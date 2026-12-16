# Changelog

What changed in each version of Logiq Studio. The release workflow publishes a version's section as its release notes, and installed copies show it when they offer the update.

## 1.14.1

- **PHP completion**: right after Intelephense started, completion could stay empty at the place it was first asked for, even after a second Ctrl+Space. Intelephense gives an empty answer while it indexes and keeps it for that place; the app now doesn't ask it until it has finished.

## 1.14.0

- **Tested in the real app on every change**: 22 journeys drive the release build with real mouse and key input, from typing and running to the debugger, the designer, JUnit, JShell, Git, the UML diagram and the update window, plus a short journey for each language and build tool. They run in CI with JDK 17, 21 and 25, Maven, Gradle, Kotlin, Python, PHP and C installed, and after each release the previous version must update itself with your tabs and unsaved text intact.
- **JShell**: a line typed right after JShell started again was lost; the input now waits until JShell is there.
- **Build tasks**: a Maven or Gradle task chosen while the terminal was still opening could get lost; it now waits for the shell.
- **Java language server**: its current builds need Java 25. It now runs on the newest JDK that is new enough while your project keeps its own JDK, and says which Java to install when none is, instead of waiting and giving up. Its first start in a project may take up to five minutes (it indexes the JDK) instead of giving up after one on a slow computer.
- **French**: the settings search fits its field.

## 1.13.0

- **Stop ends everything a program started**, and closing Logiq Studio, even after a crash, ends what still runs: the object bench and PHP's web server kept running before. A program that ends by itself leaves what it opened alone.
- **Saving waits for a file another program holds** (OneDrive, a virus scanner) and says so in plain words if it stays busy.
- **Tests**: names as `@DisplayName` gives them, and what each test printed, under it. JUnit 4 tests run beside JUnit 5's when `junit-4.13.2.jar` and `hamcrest-core-1.3.jar` are in `lib`.
- **Updates** show what changed in every version since yours, and keep your open tabs (and, with hot exit, unsaved text) through the restart.

## 1.12.2

- **Tests can be stopped**: a test that never ends has a **Stop** button now, and closing Logiq Studio ends it too.
- **Clicking a test** goes to the line that failed; nested and parameterised tests open at their method.
- **JShell**: stopping it, or closing Logiq Studio, also ends an endless loop in it, and clicking Start twice no longer breaks it.
- When JUnit can't run the tests, the Output panel says why.
- The update window shows these notes formatted.

## 1.12.1

Fixes found by testing the installed app:

- **Unsaved text is no longer lost** when Logiq Studio is started by opening a file or folder: the last session comes back first.
- **The GUI designer works with a real mouse**: moving, resizing and drawing components, and a double-click to open a handler, did nothing before. Next to the code, where there is little room, it shows icons only and puts the settings below the window.
- **JShell and JUnit** find the libraries in a project's `lib` folder, and JShell knows classes without a package.
- The **Java language server** notices libraries added while it runs, so JavaFX code no longer stays red.
- A mistake is shown once instead of twice, **Stop** is no longer reported as an error, and compiled classes stay out of Git.

## 1.12.0

- **JavaFX windows run**: **Run** in a JavaFX window's designer (or Run → Add JavaFX to the project) downloads OpenJFX 21 (about 9.4 MB) from Maven Central into the project's `lib/javafx` folder, after asking; then compiling, running, debugging, the object bench, JUnit and JShell all find it. The first JavaFX window of a project gets a class that opens it, and there is a **JavaFX window** project template.
- Compiling copies FXML files, style sheets and images next to the classes, so `getResource` finds them (the images of Swing windows too).

## 1.11.0

- **JavaFX layout panes** in the GUI designer: a JavaFX window and its panes can be a **VBox**, **HBox**, **FlowPane**, **GridPane**, **BorderPane** or **StackPane**, drawn as JavaFX lays them out. Dragging a component in picks its place, its cell in a GridPane (a new row or column past the last) or its region; the arrow keys move it to the next cell or place.

## 1.10.0

- **JavaFX windows** in the GUI designer: **File → New JavaFX window** makes an `.fxml` file and its controller class, and the designer draws the window in JavaFX's look with Button, Label, TextField and the other controls, panes inside panes. Ticking an event writes `onAction` (or a mouse or key event) and a handler in the controller; renaming a component renames it there too. What the designer doesn't know in an FXML file is kept. Running JavaFX windows comes in a later version.

## 1.9.0

- **Layout managers** in the GUI designer: a panel, or the window itself, can lay out what is in it with a **FlowLayout** (rows), **GridLayout** (cells of the same size) or **BorderLayout** (top, bottom, sides and centre), chosen on the right. The designer draws it as Swing will; dragging a component changes its place in the order or its region, and switching layouts keeps everything where it was.

## 1.8.0

- **Components inside panels** in the GUI designer: drop or draw a component onto a panel and it goes inside it, panels inside panels too. Moving a panel takes what is inside along; drag a component onto another panel or out into the window, or choose **Placed in** on the right, to put it somewhere else. Deleting, copying and duplicating a panel include its contents, and the code adds each component to its panel.

## 1.7.0

- **Your own snippets**: Settings → Snippets lets you write snippets yourself: the language, the words that call one, a description and the code, with `${name}` for a field to fill in and `${}` where the cursor ends up. Edit → Save selection as snippet starts one from the code you selected. They expand with `Ctrl+Space` or `Tab` like the built-in ones, come first when both use a word, and go along when you export your settings.

## 1.6.0

- **Snippets for every language**: type a short word and press `Ctrl+Space` or `Tab` to write out the whole piece of code: `sysout` becomes `System.out.println();`, `fori` a counting loop, `main` the main method, and `!` in an HTML file the page skeleton. `Tab` then moves through the fields to fill in. About 330 of them for Java, Kotlin, Python, JavaScript and TypeScript, HTML, CSS, C, C++, PHP, SQL and Markdown; they also show in the suggestion list with a preview, and Edit → Insert snippet lists them all.
- **Java suggestions** without the language server show again: keywords, your classes and their methods were left out of the list.

## 1.5.0

- **Undo and redo in the class diagram**: `Ctrl+Z` takes back what you did in the diagram and `Ctrl+Y` (or `Ctrl+Shift+Z`) does it again, also from the Edit menu and the diagram's toolbar. It covers moving boxes, notes and lines, hiding and choosing classes, arranging, and the code the diagram wrote: attributes and methods, inheritance, associations, new classes, aggregations and compositions. Code you changed by hand in the meantime is left alone.

## 1.4.0

- **Nassi–Shneiderman diagrams (structograms)**: View → Nassi–Shneiderman diagram of this method (`Ctrl+Alt+N`) draws the Java method at the cursor beside its code and follows it as you type: decisions, multiple choices, loops, exits, try/catch and calls. File → New Nassi–Shneiderman diagram lets you draw one without code, block by block. Both can be exported as PNG or SVG or copied as an image.
- **Aggregation and composition** in the class diagram: right-click an association to give it a hollow or a filled diamond; the choice holds for the whole project and appears in the PlantUML and Mermaid export.
- **Settings, reorganised**: sections on the left, a search for any setting, the theme chosen from small pictures, and no more long scrolling.
- **The file tree**: files no longer look as if they were inside the folder above them.

## 1.3.0

- **Set up languages from the app** (Help → Set up languages): for Java, JavaScript and TypeScript, Python, C and C++, PHP, Kotlin and Git it shows what each needs and whether it is installed. **Install** sets it up with winget in a terminal (where you answer its questions), and Logiq Studio notices when it is ready, without a restart. Every language also has its download page.
- "No compiler was found" messages and the tool menus in the status bar lead straight there.
- **Terminal cursor** (Settings → Terminal): a block, a vertical line or an underscore, blinking or not.
- **Fixed**: when debugging started, a breakpoint near the beginning of a program could be passed over.

## 1.2.0

- **Java problems while you write**: a moment after you stop typing (and after saving), your Java code is checked in the background with what is in the editors, saved or not. A mistake you fix is no longer marked, and a new one shows up, without pressing Run. Opening a folder shows its problems right away. (Maven and Gradle projects are still checked when you build.)
- **The message next to the line**: a line with a problem says what is wrong after its code, so you don't have to point at the underline; "cannot find symbol" says which name it is.
- **No false syntax errors**: once the compiler has accepted the code, the quick syntax check no longer marks newer Java that it doesn't know.
- **New classes appear in the diagram**: classes you add while writing are brought into view in the class diagram, without opening it again.

## 1.1.1

A visual polish release.

- **Corners that fit**: every panel has the same rounded corners, and what sits in a corner (tabs, the panel's tab switcher, the drop preview, the class diagram, the web preview) follows its curve.
- **Nothing cut off**: menus taller than the window scroll; search results keep the match in view; when the tabs don't fit, the active one is scrolled into view and the edges fade; long variable names and values in the debugger end in an ellipsis; the warning marker next to a line is whole again.
- **Top bar**: the menus and buttons no longer slide under the search field in a small window.
- **Debugger**: the call stack shows each method with its file name.
- **Contrast**: red badges and buttons, and in the light theme hint text, success messages and error counts, are easier to read.

## 1.1.0

- **Drag files into a split view**: drag a file from the explorer, or a tab, onto the editor. A preview shows where it will land before you let go: in this editor, or (over the right part) in a new editor at the side. Files dropped on the tab bar open at that place among the tabs. Dropping a file on the code now opens it instead of typing its path in.
- **Smooth panels**: the side bar, the bottom panel and the web preview slide in and out, and a new view or panel tab fades in. Reduced motion turns this off.
- **Several class diagrams at once**: each `.uml` file opens in its own tab next to the project's diagram instead of replacing it.
- **Fixed**: the UML button on the left closed the open diagram instead of showing it.
- **Fixed**: the heading of the source control view had lost its style.

## 1.0.0

The first release with an installer.

- **Installer and updates**: a Windows installer for your user account (no administrator needed). Logiq Studio looks for a newer version at start and installs it when you agree; updates are signed.
- **Opens your files**: Java, HTML, CSS, JavaScript, Python, C, C++, Kotlin, PHP, SQL and class diagram files can be opened with Logiq Studio from Explorer, and folders have *Open with Logiq Studio* in their menu.
- **Spanish and French**: the interface and the manual, next to English and German.
- **Manual and tour**: `F1` opens the manual; a short tour shows the window the first time (again from Help).
- **Accessibility**: the class diagram can be read with a screen reader and used with the keyboard; focus is visible everywhere; reduced motion is respected; contrast was raised where it was low.
- **Faster with large projects**: very large files, folders with many files and diagrams with hundreds of classes stay responsive.
- **Log and crash reports**: errors are written to a log file on your computer (never the text of your files); after a crash the report is shown at the next start.
- **Settings as a file**: export your settings and import them on another computer.

## 0.8.0

- GUI designer for Swing windows: drag components into a window, set properties and events; the code is written into the class and stays editable.

## 0.7.0

- Python, C, C++, PHP, Kotlin and SQL as language plug-ins; class diagrams from Python classes; SQL results in a grid.
- Git: merge and rebase with conflict resolution in the editor, stashes, tags and blame.

## 0.6.0

- Integrated terminal, Git (source control view, diffs, history, clone), Maven and Gradle projects, Java refactorings, Stylelint.

## 0.5.0

- Language servers for Java, JavaScript, TypeScript, HTML and CSS; right-angled lines and several diagrams per project.

## 0.4.0

- Debugger, sequence diagrams, JUnit, JShell, JAR export and Javadoc.

## 0.3.0

- Editing code from the UML diagram; the object bench.

## 0.2.0

- Editor depth: completion, navigation, formatting, search in files, split view.

## 0.1.0

- The foundation: editor, explorer, compile and run for Java, the live UML class diagram, web preview.
