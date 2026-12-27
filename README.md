# Clock

A phone app for clocking in and out. Everything stays on the worker's phone: no server, no accounts, no running cost.
It opens and works with no signal once it has been installed.

- Clock in and out with one button, and see hours and minutes for each week.
- Give a shift a title by typing or tapping the mic.
- Fix a shift, add a missed one or remove one. Changing hours needs a reason and goes in the edit log.
- **Send these hours** makes a spreadsheet of the week, with titles and every edit, and opens the phone's share menu.

## Good to know

- Nobody else can see the hours until the worker sends them.
- If the phone is lost or its browser data is cleared, anything not sent is gone.
- Times come from the phone's clock. The edit log can't be changed in the app, but someone technical could alter data on
  their own phone. If that matters, this app isn't enough on its own.
- Unpaid breaks are not deducted, so clock out for them.
- Dictation uses the phone's own speech recognition, which may send audio to Apple or Google and usually needs a
  connection. The rest of the app doesn't.

## Work on it

    npm start        # try it at http://localhost:8795
    npm run stamp    # after any change in public/, so phones pick it up
    npm test

Pushing to `main` tests the app and publishes `public/` to https://julianxyt.github.io/clock-in/. GitHub only holds the
app's code, never anyone's hours. Keep that address: hours are tied to it, so moving the app makes it look empty.

## Put it on a phone

Open https://julianxyt.github.io/clock-in/ and add it to the home screen **before** clocking in for the first time.

- iPhone: in Safari, tap Share, then Add to Home Screen.
- Android: in Chrome, open the menu, then Add to Home screen.

Always open it from the home screen icon. On iPhone the icon and Safari keep separate hours.
