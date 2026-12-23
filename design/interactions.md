# Interaction conventions

Use these as design targets and as tests for a new tool. Choose the simplest native control that works, then add the specific behavior the instrument needs.

## Editing

- A drag is one edit. Capture the active pointer, wait for the first real value change before taking history, and release on up, cancel, lost capture or blur. A click that changes nothing preserves Redo. Group repeated keys and wheel momentum into one edit per gesture.
- In a scrollable panel, wait about 8 CSS pixels for touch intent. A vertical swipe scrolls without changing a range. A horizontal drag updates it continuously. Keep taps usable. On drawing or performance surfaces handle each contact independently and avoid disabling scrolling for the whole page.
- Use the same units and endpoints for number entry, dragging, keyboard input and accessible value text. Keep log and cubic scales reversible. Offer Shift for fine adjustment, arrows for steps and Home/End for limits. Use the [shared slider](../kit/modules/web/slider.ts) for horizontal parameters. Keep the caption, proportional fill and right-aligned number inside one control. Keep the chosen value readable as modulation changes the result.
- A short audition returns to the previous state on release. A committed change can be undone. Indicate whether recording is active and what is being captured. Keep pressure response curves local to the instrument.
- Use Save for the local library, Save a copy for an editable file, Export for finished media and Share for handing something to another person. Explain what travels with a file. A cancelled share must never trigger a download.

## Filled sliders

- Drag anywhere for continuous changes. A single track tap previews its position and commits after 300 ms. A second tap nearby resets to the parameter’s default without committing the first tap. Right-click also resets where the app has no specific context menu. In Rift, routable effects keep their routing menu.
- Tap the number to type without jumping to the end of the range. Enter or F2 starts entry from the keyboard. Enter or moving focus commits a valid number. Escape cancels. Show units, allow a decimal comma and make a bad entry visible. Backspace or Delete on the focused slider resets.
- Center the label and number vertically. By default, draw a thin, full-height line at the fill edge behind the text. In forced colors, retain the outline and the value line.
- Use the kit’s [linked slider](../kit/README.md#add-linked-sliders) for controls like Prism’s. The number and bottom line show the chosen value. Keep a vertical guide visible at that value, draw each source’s range along the top and move the fill with the live result. Highlight the active source and its range on hover, focus or drag. When two sources pull in opposite directions, match their buttons to the left and right ranges once the drag ends.
- Preserve a native range for assistive technology. Every step must change the visible or announced value. Keep vertical finger and pen scrolling available.

## Keyboard and touch

Use Command or Control with Z to undo, Shift+Z with the same modifier to redo and S to save where applicable. Esc dismisses a transient editor and returns focus. Leave text editing, native slider keys and input method composition alone. Space can toggle playback when focus is outside an interactive control. Show focus clearly, expose toggle states, label values and announce completed actions or errors without narrating every frame.

Aim for 44 × 44 CSS px touch targets and keep neighboring hit areas separate. Prefer pointer capability to device detection. Test mouse, trackpad, pen and fingers. Missing pressure, constant mouse pressure and denied sensor permission must all have usable fallbacks.

## Before shipping

- Start at phone portrait, short landscape, tablet and desktop sizes. Open an example, make one change, undo, redo and open it again with only a keyboard. Test a vertical swipe over a control, cancelled drag and pointer release outside the panel.
- Edit from two windows. Recover both drafts after reopening. Exercise an interrupted write, exhausted quota and invalid import. Keep the last durable copy available, explain the failure and allow a portable copy. Check that opening a project never silently overwrites the original.
- Install under a nested path and verify the ready indicator. Disconnect, reopen with a query and fragment, then try a partial update and an evicted asset. An update must leave an open session intact. Keep user files out of the offline cache.
- Run the standalone file with networking disabled. Test Mac launch, permission denial, cancelled save, quit during save and repeated WebKit termination. Stop automatic retries on the third termination in a minute.
- Test with reduced motion, enlarged text, audio off and missing hardware. Check status labels against real backgrounds. Confirm the release ZIP name, version, notices, checksum and launcher links.
