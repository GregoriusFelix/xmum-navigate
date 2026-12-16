# XMUM Navigate

A campus companion web app for Xiamen University Malaysia (XMUM). It gives walking directions between buildings, shows the way to an office inside a building, recommends a venue for an event, and lists what the canteen stalls sell.

It runs in the phone's browser, with no app to install and no account needed.

Final Year Project by Erawan Gregorius Felix Caton (SWE2309430), supervised by Dr. Subashini Raghavan.

> **Student project, not an official XMUM service.** Walkways and building outlines are real (from OpenStreetMap). Offices, venues, menus, opening hours and the indoor floor plans are **sample data** until the real data is collected.

## What it does

| Feature | What the user gets |
| --- | --- |
| **Campus map** | Search a building, office, venue or stall and get a walking route from where you are, with time, distance and turn-by-turn steps named after nearby buildings ("Turn right near D3 Residence"). |
| **Route types** | *Shortest*, *Scenic* (prefers nicer paths), or *Scenic stop* (detours past a chosen spot). |
| **Indoor map** | Floor plans with a floor switcher. Pick a room and the app draws the route from the entrance, including the lift or stairs, with step-by-step directions ("Leave the stairs and turn right"). Users tap Next as they walk; indoor position is not tracked. |
| **Venue finder** | Enter the number of people, event type, facilities and indoor or outdoor; get the top three venues with a match score. |
| **Canteen directory** | Stalls with menus, prices and opening hours. |
| **Saved places and history** | Optional sign-in to keep favourite places and recent routes. |
| **First-time tour** | A short guided tour that highlights each part of the map the first time it opens. |
| **AR guide** *(experimental)* | Camera view with an arrow pointing along the route. Needs HTTPS, a camera and a compass. |
| **Admin page** | Edit places, offices, venues and stalls, and switch the routing algorithm and venue weights. |

Light and dark themes, phone and desktop layouts.

## How it works

```
Browser (React)  ──HTTPS──>  API (Node + Express)  ──>  JSON data file
   Leaflet map                 route search               places, paths, venues,
   OpenStreetMap tiles         venue scoring              stalls, indoor plans
```

- **Outdoor routing.** Campus walkways from OpenStreetMap form a graph of points and paths. The server searches it with **A\*** or **Dijkstra** (chosen on the admin page; "both" runs the two and compares them). A building with several entrances is routed to its nearest door.
- **Indoor routing.** Each floor plan is a small graph of corridor, door, lift and stairs points measured in metres. Lifts and stairs at the same spot on each floor join the floors. Directions come from the angle at each turn and the nearest room door.
- **Venue recommendation.** Each venue is scored on four criteria (capacity, event type, facilities, setting). The score is their weighted sum, and the weights can be swapped on the admin page.
- **Data.** Everything lives in one JSON file ([backend/data/campus.sample.json](backend/data/campus.sample.json)). Admin edits are written to `backend/data/campus.json`, which is not committed.

## Project layout

```
xmum-navigate/
├── frontend/          React 18 + Vite, Leaflet map, lucide icons (deployed on Vercel)
│   └── src/           MapPage, IndoorPage, ARGuide, Tour, feature pages, styles
├── backend/           Node + Express API (deployed on Railway)
│   ├── src/           index.js (API), routing.js, indoor.js, venues.js, store.js
│   ├── data/          campus.sample.json (all campus data)
│   ├── scripts/       sample-indoor.mjs (writes the sample floor plans)
│   └── test/          node:test tests for outdoor and indoor routing
├── design/            indoor-map-guide.html: style guide for drawing real floor plans
└── start-demo.bat     starts both servers on Windows
```

## Run it locally

You need [Node.js](https://nodejs.org/) 18 or newer.

**Windows:** double-click `start-demo.bat`. It opens the backend and frontend in two windows.

**Any system:**

```bash
# Terminal 1: API on http://localhost:3000
cd backend
npm install
cp .env.example .env   # set ADMIN_PASSWORD to turn on /admin
npm run dev

# Terminal 2: website on http://localhost:5173
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Routing only starts from inside the campus, so off campus, sign in at `/admin` and use **Test start** on the map to pick a starting point.

Phones only allow location, camera and compass on HTTPS pages, so test the GPS and AR features on the deployed site or through an HTTPS tunnel.

**Tests**

```bash
cd backend
npm test
```

## Deployment

**Frontend (Vercel):** import the repo, set **Root Directory** to `frontend`, framework preset **Vite**. Set `VITE_API_URL` to the backend's address.

**Backend (Railway):** import the same repo, set **Root Directory** to `backend`, start command `npm start`. Set `ADMIN_PASSWORD`.

## Drawing real floor plans

Open [design/indoor-map-guide.html](design/indoor-map-guide.html) in a browser. It shows the colours, line weights and symbols the indoor map uses, and how to place rooms, doors and walking points so a traced floor converts straight into the data file. The data format is described at the top of [backend/scripts/sample-indoor.mjs](backend/scripts/sample-indoor.mjs).

## Status and limits

- Outdoor walkways and buildings: real, from OpenStreetMap. A surveyed GPS dataset of campus paths is planned.
- Offices, venues, canteen menus, hours and scenic scores: sample data.
- Indoor floor plans: made-up sample layouts for A1 and A2, clearly labelled in the app. Lift and stairs timings are placeholders.
- Indoor position is not tracked.
- The AR guide is experimental and not yet tested on campus.

## Credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL.
- Campus and library photos from Wikimedia Commons (public domain). "Xmumtree" by Doodoris, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
