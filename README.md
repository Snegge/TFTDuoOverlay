# TFT Duo Overlay

A local OBS overlay for **TFT Ranked and Double Up**. Rank emblems and exact ranks take center stage, with subtle player names and LP. The last ten placements appear as individual badges below the card on a transparent background. Double Up shows **both players with their own Double Up ranks** and counts shared games using team placements **1–4**.

## Getting started

Install Node.js 22 or newer. No additional packages or build steps are required. Open a terminal in the project directory and run:

```powershell
npm start
```

1. Open <http://127.0.0.1:3210> in your browser.
2. Select Ranked or Double Up and your server region. Enter the in-game names and tags (both Double Up accounts must be in the same region).
3. Enter your own development API token from the [Riot Developer Portal](https://developer.riotgames.com/) and save.
4. Add an OBS **Browser source** with the URL and dimensions shown in Settings (recommended: `http://127.0.0.1:3210/overlay?scale=2`, **1520 x 600 pixels**). The page background is transparent. Use the overlay URL, not the settings page.
5. Keep the local service running while streaming. Stop it with `Ctrl+C`.

The settings page includes a labeled **demo preview** that follows the selected game mode, also available at `/overlay?demo=1` or `/overlay?demo=1&mode=ranked`. The copied OBS URL never includes demo data. The rank card fits its content instead of filling the browser source; unused canvas space stays transparent. Placement badges wrap below the card. Double Up uses gold for 1st, silver for 2nd, and dark gray for 3rd and 4th. Ranked uses gold for 1st, silver for 2nd, bronze for 3rd, light gray for 4th, and dark gray for 5th–8th.

### Display options and sharp scaling

Use **Show placement badges** and **Show average placement** to toggle either element independently. The full-width **Ranked / Double Up** toggle and both visibility switches save automatically and update open overlays within about half a second, without **Save & connect**. The first account setup still requires saving players and a token. If no duo partner has been saved yet, enter and save one before switching to Double Up. Your partner remains stored while Ranked is selected. These changes preserve your session and token and do not submit unsaved account edits. **Save & connect** is only needed for player, region, or token changes. New mode data is fetched if it is not already cached.

**OBS render resolution** offers 1x (760 x 300), 2x (1520 x 600), and 3x (2280 x 900). Copy the generated URL and set the matching Width and Height in the OBS browser source properties, then scale the source down to your preferred on-screen size. The page renders text, borders, and badges at the higher resolution; the preview remains at 1x. Existing URLs without a scale parameter still render at 1x.

Dragging the source larger in OBS only enlarges its rendered texture. It cannot request additional detail from the page automatically. For a larger overlay, increase its render resolution first. Avoid scaling beyond the source's native size; rank emblems are PNG assets with finite detail. See the [OBS Browser Source documentation](https://obsproject.com/kb/Browser-Source) for viewport settings.

### Replacing the token

Riot deactivates development tokens after 24 hours. Once a token is stored, settings show **Token saved locally** instead of an empty token field. Select **Change token**, enter a new token from the Developer Portal, then select **Save & connect**. **Cancel token change** discards your input and keeps the existing token. Editing other settings also keeps the saved token. **No restart is required; your session is preserved.** The saved status confirms storage, not token validity; check the connection message below the form. After a 401/403 response, API requests pause until you save the settings again.

Tokens and account settings are stored locally in `.data/config.json`. This directory is excluded from Git. The API never returns the token to the interface. The file stores the token in plain text: do not share or publish it. The app binds only to `127.0.0.1`, validates Host and Origin, and requires a custom request header for changes. It is intended for a local PC, not public hosting.

### Session behavior

- Saving settings for the first time starts a session. **Start new session** starts from now; expand **Include earlier games** to optionally choose a time within the last seven days.
- Only completed games that **started at or after this time** count. A game already in progress when the session starts is excluded.
- Restarts and token changes preserve the session start. Changing players or region starts a new session.
- Normal games, Hyper Roll, and other queues do not count toward Ranked or Double Up statistics.
- Double Up only counts games in which both selected players were on the same team. Each match counts once. Badges show the last ten matching games, newest first. The optional average appears to the right of the ranks and covers the entire session, not only the last ten games. Double Up shows one shared team average (1-4). Empty sessions display a dash.
- Double Up currently uses individual placements 1–8: 1/2 → team placement 1, 3/4 → 2, 5/6 → 3, 7/8 → 4. The app checks for eight distinct placements before deriving teams. Matches with a different data shape are skipped with a warning. Confirm this mapping with your actual matches during the first live test.
- A missing entry for the selected ladder is shown as **Unranked**. HTTP errors are not disguised as Unranked results.

## Riot integration

| Purpose | Endpoint |
| --- | --- |
| Name + tag → PUUID | `GET /riot/account/v1/accounts/by-riot-id/{gameName}/{tagLine}` |
| Rank data for each player | `GET /tft/league/v1/by-puuid/{puuid}` |
| Match IDs since session start | `GET /tft/match/v1/matches/by-puuid/{puuid}/ids` |
| Match details / placements | `GET /tft/match/v1/matches/{matchId}` |

Ladders: `RANKED_TFT` / `RANKED_TFT_DOUBLE_UP`. Match queues: 1100 / 1160. Rank requests use the platform host (for example, `euw1`); matches use the regional host (for example, `europe`). Account resolution for SEA uses `asia`.

A central poller refreshes data approximately 60 seconds after the previous refresh finishes. OBS only reads the local cache. Riot requests run sequentially, at least 1.3 seconds apart. Match details are cached, and long match lists are paginated. HTTP 429 responses respect `Retry-After`; network and server errors preserve the last values with a visible notice. A second OBS tab does not generate extra Riot requests. Loading a long session takes longer, and Riot may delay publishing new match data.

Team assignment does not use an undocumented `partner_id` or fetch live opponent data. Users enter a current token and real accounts locally; actual Riot responses cannot be verified without these inputs.

## Development and tests

```powershell
npm test
```

The Node test runner uses synthetic Riot responses to check separate ladders, team placements, session filtering, duplicates, pagination, token replacement, rate limits, concurrent configuration changes, HTTP access protection, and persistence. Tests require no API keys.

`server.js` provides HTTP and local storage. `src/riot.js` handles Riot requests, `src/tracker.js` refreshes the session, and `src/stats.js` validates inputs and calculates statistics. The interface in `public/` requires no framework.

To use a different port in PowerShell, set `$env:PORT=3211` before running `npm start`. Use the same port in OBS. Additional instances sharing a Riot token can collectively reach its request limit.

## Sources and usage

- [Riot TFT documentation](https://developer.riotgames.com/docs/tft)
- [Riot API reference: TFT League](https://developer.riotgames.com/apis#tft-league-v1), [TFT Match](https://developer.riotgames.com/apis#tft-match-v1)
- [API keys and limits](https://developer.riotgames.com/docs/portal#web-apis_api-keys)
- [Queue constants](https://static.developer.riotgames.com/docs/lol/queues.json)
- [Rank emblems via CommunityDragon](https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem/) — bundled locally; see [ASSETS.md](ASSETS.md).

This public repository contains source code, not a public Riot data service or a shared token. Development keys are intended for development; Riot offers personal keys for ongoing personal use. A publicly offered service requires the appropriate Riot approval/production key and, where applicable, RSO under the current policies.

TFT Duo Overlay isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
