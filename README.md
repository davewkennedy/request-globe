# Request Globe

A realistic 3D Earth where every request to a web server flies in as an arc
of light. Requests that get an answer land on the server. The ones that are
turned away break on a shield.

![A wave of attacks breaking on the shield, at night](docs/storm.jpg)

It can play a made-up day, your own IIS, Apache or Nginx logs, or a
server's log live. It runs on your own computer, and nothing from a log
leaves it.

*The pictures here show the made-up day. No real addresses are in it.*

## Start it

You need [Node.js](https://nodejs.org) 20 or newer, and a current browser.

On Windows, double-click `Request Globe.cmd`. The first time, it downloads
the parts it needs.

Anywhere else:

```
npm install
npm run build
npm start
```

Then open http://127.0.0.1:8260/

The made-up day works right away. Real logs need the city list first.

## Get the city list

To know where an address is, the globe looks it up in a list on your
computer. The list is free and comes from DB-IP, who make a new one every
month.

1. Download "IP to City Lite" as CSV from
   https://db-ip.com/db/download/ip-to-city-lite
2. Run `npm run geo -- path/to/the-file.csv.gz`

Places are approximate: the right country nearly always, the right city
much less often. A VPN or cloud address shows where that service is, not
where the person is. An address the list doesn't know is counted but gets
no arc.

## Choose what to play

Use the Logs button, bottom right.

- **Made-up day.** One pretend day at a small web server.
- **Open log files.** IIS, Apache or Nginx access logs, plain or `.gz`, one
  or many at once.
- **Open a folder.** Every web log in the folder and in all the folders
  inside it. Files that aren't web logs are left out, and so are second
  copies of the same log.
- **Live from your server.** Follows your server's log as it's written. It
  opens on the last hour, catches up in about 30 seconds, then stays about
  a minute behind, because IIS saves its log in batches.

You can also drag files or a folder onto the page. It holds about 3 million
requests at once. With more than that, it keeps the newest.

## The colors

They show what the visitor was after, not what the server answered. Only
ordinary requests are split by the answer.

- **Blue, Served.** An ordinary request that got what it asked for (2xx).
- **Mint, Redirects.** An ordinary request answered with a 3xx: sent on to
  another address, such as the https one, or told that nothing had changed
  since the browser's last copy (304). One that was sent on bounces off
  the server. The next request from the same address and browser name,
  within ten seconds, says what happened next:
  - **Followed.** The bounce hops back a little way. Once it's back, what
    they asked for next flies in on its own, in its own color: served,
    not found, another redirect (which bounces again), or the same probe
    or attack, sent on to the secure address first. It counts as its own
    kind, and its card says a redirect sent it there.
  - **Not followed.** Nothing came, or a probe for something else: a
    robot that gave up, or a scanner moving on down its list. It goes all
    the way home, and a ring shows where.

  Browsers follow at once; many robots never do. It's a good guess, not a
  certainty. The request that follows may set off a moment later than it
  really came, so the two don't fly at once.
- **White, Not found.** An ordinary request that missed, such as an old
  link. Real logs call this Errors.
- **Amber, Probe.** Looking for passwords, logins or weak spots. Most
  probes get a 404 too.
- **Red, Attack.** Trying a known hole, or looking for a back door.
- **Violet, NemesIIS.** Suspected NemesIIS, which hides program code in the
  address to make a Windows web server run it.

The sorting goes by patterns in the address that was asked for, so treat it
as a good guess. "Got a page back" means the server answered with
something. It doesn't mean anyone got in.

![Suspected NemesIIS requests, with one of them opened](docs/nemesiis.jpg)

## Controls

- **Drag** to turn the Earth, **wheel or pinch** to move in and out, and
  **right-drag** to tilt.
- **Click an arc** to see who sent it and what it was after. "Ride along"
  flies with it; with a redirect it rides the bounce too, then on to what
  they asked for next, or all the way home. "Only this visitor" hides
  everyone else, in the sky, the counts and the timeline, so you can see
  when they came and how often they came back.
- **Show entry**, on a request from your own logs, opens its line exactly as
  the server wrote it. Point at a part to see what it is, or copy the line.
  If you opened logs from several sites, the card also says which site it
  was for, going by the folder or file the log was in.
- **Click or drag the timeline** to jump. Click a name to go to that wave.
  In your own logs, NemesIIS visits get a name too.
- **Wheel or pinch on the timeline** to zoom in on part of the log. Then a
  drag slides it left and right. "Whole log" zooms back out.
- **Click a count** at the top left to hide or show that kind of request,
  in the sky and on the timeline. Showing redirects also shows what each
  visitor asked for next, in its own color.
- **Click the speed** to pick another, from real time to a day a second.
  A day a second plays half a year in three minutes. At that speed the sun,
  moon and stars hold still, or night would sweep round the Earth every
  second. The sky shows a sample of the flood; the counts count it all.
- **Space** pauses, the **arrow keys** step back or forward, and **Esc**
  closes what's open, then brings everyone back.
- **T** lets the camera fly itself, **U** switches between UTC and local
  time, **L** turns the request list off or on, and **H** hides everything
  but the Earth.
- **Sound** is on. Browsers hold it back until your first click, tap or key
  press. The Sound button turns it off, and it stays off next time.
  Minimized or behind another window, it plays on and you still hear it.
  The copy on a website goes quiet.

  A page served rings a soft bell and a redirect a round bong, like
  something bouncing. Probes and pages that aren't there knock on the
  shield. An attack snarls over a low growl, loud enough to be heard over
  the rest, which dips for a moment to let it through. NemesIIS goes off
  like a small explosion.

![A request's card with its line from the log, all made up](docs/entry.jpg)

When the log runs out, a card sums it up: how many requests, from how many
countries, the busiest day, and how many probes and attacks got a page
back. It stays up with the controls hidden, so a video can end on it. Space
plays the log again.

The cog at the bottom right has seven settings. They're all remembered.

- **Flat Earth** swaps the globe for a map of the whole world, without
  clouds. Drag to move it, and zoom with the wheel or a pinch. The map goes
  on forever to the sides. Fixed view, the tour and "Ride along" are for the
  globe, so they wait until you switch back.
- **Footprints** leaves a mark at every place that sends a request, in the
  color of what it has sent most. The mark grows each time that place comes
  back, so a long log slowly draws a map of who has been knocking.
- **Fixed view** holds the Earth and the stars still, which is easier on
  the eyes at high speed and makes a steadier video. You can still turn the
  Earth by hand. The sun and moon aren't drawn, because they'd whip past.
- **Day and night** can be turned off for daylight everywhere, on the globe
  and on the map.
- **Request list** can be turned off. Narrow screens never show it.
- **List beside the map** is for Flat Earth. The map makes room for the
  list, so the whole world stays in view. Turn it off to have a bigger map
  with the list over it. Windows under 1,000 pixels wide always do that.
- **Hum** is the low sound of space. Turn it off to hear only the
  requests.

![The same attacks on the flat map, with night over the Americas](docs/flat.jpg)

## Set up live

Copy `live.example.json` to `live.json` and fill in:

- `logs`: the folder your server writes its log to. You can list more than
  one, or name the folder that holds a folder for each site (on IIS,
  `LogFiles`, with `W3SVC1`, `W3SVC2` and so on inside). The globe then
  follows every site in it, including ones added later. It looks one
  level down only, and only ever reads.
- `clock`: optional, and only on Windows. The server's name or address on
  your network. The globe asks how far off that server's clock is, so it
  can keep up with the log. Times on screen are always the log's own.

## Privacy

The page loads nothing from the internet, and the little server behind it
answers your own computer only. The server on the globe sits in the Mojave
Desert, not at a real address.

`live.json`, the `geo` folder and `*.log` files are ignored by git, so they
don't end up in a repository by accident.

## What's real

The sun, moon and stars are where they would be at the time on the clock,
so day and night fall in the right places. The clouds are a real satellite
photo from 24 September 2023, patched with another where the sun glared off
the sea, and thinned out so more of the Earth shows. The northern lights and
the lightning are made up.

The arcs show where a request came from, not the route it took. The flat
map is a Mercator map, so land near the poles looks much bigger than it is.

## Change the code

`npm run build` after any change. Two options for `node tools/build.mjs`:

- `--single` also makes one-file copies of the made-up day that open with a
  double-click.
- `--web --about=https://example.com/about` makes `dist-web`, a copy for a
  website. It plays the made-up day only and can't open a log.

The 3D drawing is in `src`, with one file per part: `earth.js`,
`atmosphere.js`, `sky.js`, `aurora.js`, `arcs.js`, `footprints.js`,
`shield.js` and `post.js`. The flat map is in `flat.js`, and the globe's
camera is in `camera.js`. Logs are read and sorted in `logs.js`, and
`sites.js` works out which site each one belongs to. The timeline is in
`timeline.js`, the closing card's sums are in `ending.js`, and the other
controls are in `hud.js`.

## Credits

- Land, sea and city lights: NASA Earth Observatory (Blue Marble, Black
  Marble)
- Clouds and close-up photos: NASA GIBS (VIIRS on NOAA-20 and Suomi NPP)
- Milky Way and Moon: NASA Scientific Visualization Studio
- Mountains: Terrain Tiles on AWS (Mapzen / Tilezen)
- Stars: [d3-celestial](https://github.com/ofrohn/d3-celestial)
- 3D drawing: [three.js](https://threejs.org)
- Fonts: B612 and IBM Plex Mono
- Places: [IP Geolocation by DB-IP](https://db-ip.com), CC BY 4.0

The full terms are in `NOTICES.txt`.

## License

MIT. See `LICENSE`.
