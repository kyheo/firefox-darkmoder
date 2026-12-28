# Site fixes

A copy of the site fixes in use, so they survive a lost Firefox profile. Darkmoder keeps them in sync storage;
this folder is only the backup, not read by the extension.

One file per fix. The first line names the site rule (`/* Site: <rule> */`, a rule as in Darkmoder's settings),
the rest is the CSS: the form Darkmoder's Export writes and its Import reads. To restore them: Darkmoder's
settings → Export and import → **Import…**, and pick every `.css` file here (several at once). Fixes you already have are
only replaced after you confirm. `tests/settings.test.js` checks that these files import.

When you change a fix in Firefox, change its file here too.
