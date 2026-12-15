# Video call page

A one-page site with an 18+ check, Telegram and Discord links, and a private studio for photos, videos and text.
Node.js 22 or newer, MongoDB, no framework and no build step.

## Run it
1. Create a free MongoDB Atlas cluster in your own account. Add a database user, and allow your host's address under Network Access.
2. Copy `.env.example` to `.env` and fill in both values.
3. `npm install`, then `npm start`.
4. Open http://localhost:3000/studio and sign in with `OWNER_PASSWORD`.
5. Tick the 18+ and ownership box, save, add photos with **+**, then tick "Show my page" and save.

## Put it online
Any host that runs Node works: build `npm install`, start `npm start`, and set `MONGODB_URI` and `OWNER_PASSWORD` as environment variables.
Check that the host allows adult content. Changing `OWNER_PASSWORD` signs every device out.

Pages, styles and scripts are read once at the start, so restart the server after changing them.

## VIP
In the studio, choose **Free** or **VIP** above the plus before adding photos and videos. Each one also has a button to switch later.
Free ones are on the page and in the gallery. VIP ones are only at `/vip`, and are blurred until someone types a VIP password.

When someone pays, add them under **VIP people**: their name, 7 or 30 days, and a password (or leave it empty and one is made).
Tap **Copy message** and send it to them. Their days start the first time they sign in, and they stay signed in until the days are over.
Then VIP closes and they must pay again. **Renew** adds days (if still running) or starts new days at their next sign-in, with the same password.
**New password** or **Remove** signs them out at once. Passwords ignore capitals, spaces and dashes.
Each password works on up to 3 phones or browsers (`PHONES` in `server.js`). Signing out on one frees its place, and **Reset phones** frees all three.

## Phone alerts
In the studio, follow the steps under Phone alerts. The bot token is kept in your database. Alerts say who wrote, never what they wrote.

## Where things are
| File | What it does |
|---|---|
| `server.js` | Everything on the server. `START` near the top holds the first words shown |
| `views/` | The pages. `ways.html` is the Telegram and Discord buttons |
| `public/style.css` | Colours and layout. Colours are on the first line |
| `public/studio.js` | The studio: uploads, descriptions, removing location details |
| `views/chat.html`, `public/chat.js` | The visitor's side of the chat |
| `views/inbox.html`, `public/inbox.js` | Your inbox at `/inbox`: reply, block, delete |
| `public/talk.js` | What both sides of the chat share |
| `views/gallery.html`, `public/gallery.js` | The gallery at `/gallery` |
| `views/vip.html` | The VIP page at `/vip`. Passwords, days and access are in `server.js` under "VIP" |
| `public/viewer.js` | Opening photos and videos large |
| `public/home.js` | The photos in the call, copying the Discord name |

Limits: 50 MB a video, 60 photos and videos. Change `MAX_VIDEO` and `MAX_ITEMS` in `server.js`, and the 50 MB check in `public/studio.js`.
Chats are text only and are deleted after 30 days without a message (`QUIET` in `server.js`). A blocked visitor can come back in another browser.
Messages are not end-to-end encrypted: anyone who can open your database can read them.

The 18+ button only asks. Some countries require real ID checks, so look up the rules where your visitors are.
# JaysicaMagic
