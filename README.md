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
Free ones are on the page and in the gallery. VIP ones show in the gallery marked VIP. People without VIP see the picture and description, but tapping it asks them to join VIP.

When someone pays, add them under **VIP people**: their name, 7 or 30 days, and a password (or leave it empty and one is made).
Tap **Copy message** and send it to them. Their days start the first time they sign in, and they stay signed in until the days are over.
Then VIP closes and they must pay again. **Renew** adds days (if still running) or starts new days at their next sign-in, with the same password.
**New password** or **Remove** signs them out at once. Passwords ignore capitals, spaces and dashes.
Each password works on up to 3 phones or browsers (`PHONES` in `server.js`). Signing out on one frees its place, and **Reset phones** frees all three.

## Words on the page
Everything visitors read can be changed in the studio under **Words on your page**: headings, the 3 steps, buttons, the menu, the 18+ page, VIP and chat texts.
Empty a box (or tap "Use the original") to go back to the original. Ticks above the words show or hide parts of the main page.
The originals are in `TEXTS` near the top of `server.js`. Only the words she changed are saved.

## Preview
**Preview** in the studio menu (and **Preview first** next to each Save button) shows her page exactly as visitors see it: no owner bar, VIP locked. It includes changes she hasn't saved yet, so she can try things privately. She can switch between Phone, Tablet and Computer, and between the main page, Gallery and VIP.
Nothing is saved and visitors never see it. If something on the main form has a mistake (like a half-typed Telegram name), the preview says so and shows that form as it was last saved.

## My day
In the studio under **My day**: times for each day, marked Free for calls, Booked or Personal, each with a private note.
Free times for today and tomorrow show on the main page in her time zone (taken from her phone when she saves). Booked, personal and notes never show. Days older than 2 months are deleted.

## Moving previews
When a video is added, the studio takes 6 pictures from across it. Video tiles flip through them when the mouse is over them, or while they're on screen on a phone.
Videos added before this get one button in the studio, "Make moving previews for N older videos", or a button on each video. VIP videos get previews too, but the video itself still only plays for VIP.

## Look of the page
In the studio under **Look**: 6 colour themes (one light), her own button colour, fonts for headings and text, and the order of the main page's parts.
The themes, fonts and parts are in `THEMES`, `FONTS` and `SECTIONS` in `server.js`. The page reads them from `/theme.css`, which the server makes from her choice.

## Phone alerts
In the studio, follow the steps under Phone alerts. The bot token is kept in your database. Every message a visitor sends comes to your bot with their name and what they wrote, plus a link to your inbox. You reply from the inbox on the site.

## Where things are
| File | What it does |
|---|---|
| `server.js` | Everything on the server. `START` near the top holds the first words shown |
| `views/` | The pages. `ways.html` is the Telegram and Discord buttons |
| `public/style.css` | Layout. The colours come from the theme she picks (see Look of the page) |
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
