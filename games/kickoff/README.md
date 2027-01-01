# Kickoff pages: realtime rules only

The pages are static files in `site/kickoff/`: `index.html` is where students
build a robot, `board/` is the board on the projector. This folder holds just the
`database.rules.json` for the `kickoff` namespace in `server/games.json`.

The board opens a room when it gets to "Build robots" and shows its five-letter
code. Students go to `/kickoff`, type the code, and their robot is on the board
while they build it. No login: the server gives each browser tab a random id.
Never add student names or anything else about a person.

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
