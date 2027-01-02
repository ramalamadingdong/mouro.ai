# Kickoff pages: realtime rules only

The pages are static files in `site/kickoff/`: `index.html` is where students
build a robot, `board/` is the board on the projector. This folder holds just the
`database.rules.json` for the `kickoff` namespace in `server/games.json`.

The board opens a room when it gets to "Build robots" and shows its five-letter
code. Students go to `/kickoff`, type the code, and their robot is on the board
while they build it. The QR code beside it (`site/kickoff/qr.js`) opens the same
page with the room already filled in. No login: the server gives each browser tab a random id.
Never add student names or anything else about a person.

**Every new season**, edit `site/kickoff/season.js` and nothing else: parts to hide,
new names, new headings, new parts. The field and scoring come from the game file,
which is loaded on the board and never committed.

If the live connection is down, the students' page still gives a five-character robot
code to type on the board. Keep that working when you change either page.

## The link to Claude

In the board's Menu, **Connect Claude** makes a 32-character code and copies it.
Whoever has the code can put a game file on that board and read what the room has
said (`GET` and `PUT /rt/kickoff/board`, in `server/src/kickoff.js`), and nothing
else: no robots changed, no steps moved. **Disconnect Claude** ends it for good.
Only a hash of the code is stored, a board idle for a day is forgotten, and the
code never goes in this repository.

Who can do what (tested in `server/test/realtime.test.js`):

- Only the board (the host) creates a room, sees the robots in it, opens and
  closes it, and deletes it.
- A student can put in up to ten robots and change only those, while the room is
  open. They can read whether a room is open and nothing else, not even other
  students' robots.
- A robot holds its name, how it drives, its parts and a few typed ideas. Any
  other field is refused.
- Rooms idle for a day are deleted by the server's reaper. The board keeps its
  own copy in the browser.

`three.min.js` is three.js r160 (MIT). The font is Bricolage Grotesque (OFL).
