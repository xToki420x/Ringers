# Announcer recordings

Recorded announcer lines go here, one file per line, named `<cue>-<take>.mp3`
(or `.m4a`, `.wav`, `.ogg`), for example `ringer-2.mp3`. The cues and their
lines are listed in `src/audio/announcerScript.ts` and laid out for recording in
`docs/announcer-script.md`. Any cue without a recording falls back to the
device's speech voice.
