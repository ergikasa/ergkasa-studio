# @erkasa/motion (draft)

Reusable motion skills. Goals in, `erkasa.humanoid/1` channels out. It knows body proportions, never a character.

- `library/gaits.json`: motion data only (angles and times).
- `src/engine.ts`: planner, skills, inertia between skills, foot locking, seeded life.
- `test/motion.test.ts`: every skill on three bodies, planner, interruption at five moments.
- Not wired to the stager, the Gate or the renderer. Not in `pnpm-workspace.yaml` yet.

Angles: `arm_*_upper` is relative to the chest; `ankle_*` is the world pitch of the foot; `body_yaw` is 90 facing right, -90 facing left.
These sign conventions still have to be checked against `erkasa.character/1` packages.

Objects (Phase 2a): `pick_up`, `put_down` and carrying are a layer over the body. A body needs `arm` measures for them. An object is a base point and a grip height; frames report where it is and who holds it. The hand is closed through `hand_*_curl`.

Two characters: `give` and `receive` meet at one point at one moment (`at`). Each character has its own engine; nothing coordinates them yet except the script. `point` curls every finger but the index.

Face (`src/face.ts`): feelings (`neutral, happy, sad, surprised, angry, afraid`) and speech become FACS units, `jaw_open` and visemes, laid over any body motion with `withFace`. Speech is guessed from spelling until a real voice gives timings.

Register (`src/skills.ts`, listed in `SKILLS.md`): every known skill is `tested`, `partial`, `missing` or `impossible`. Nothing is skipped in silence. `run` throws a `Refusal` when a goal cannot be done; `perform` returns the frames and a report per goal (`done`, `partial`, `cut`, `failed`, `not_started`, with a code and a reason). By default a script with an unknown or unbuilt skill does not start at all. A new skill needs an entry in the register and a sample in `test/skills.test.ts`, otherwise the tests fail.

Gestures (`src/gestures.ts`): data laid over the body, so they combine with walking, sitting, jumping and speech through `with: { do: "wave", after: 0.5 }`. `arm_*_twist` turns the bent forearm out of the picture plane; a renderer must draw it shorter (forearm along its own axis: cos el, across: sin el * cos twist).
`handshake` and `hug` meet at a place and a moment that the script gives.

Dance: arms and feet are both named by side of the camera (lead, other), so the opposite arm answers a leg in both directions. Steps come whole or not at all, with the weight over the standing foot; hands stay below the top of the head. `test/skills.test.ts` checks height of the hands, face, coordination, balance, sliding, beat and soft entry and exit on both bodies.

Level 1 (`library/level1.json`, status of all 80 in `SKILLS.md`): the list of basic movements. A gesture may rest a hand on the body (`touch`: chin, mouth, chest, hip, neck); the engine finds the arm for the proportions, which needs `body.mouth` for the face. `keep: true` holds a pose until `lower_hand`. `step` walks without turning. Objects can be drunk from, eaten, dropped, thrown and caught; a throw arrives at a place at a moment, like a hand-over.

Composition (`src/compose.ts`): `greet`, `farewell`, `explain`, `argue`, `celebrate`, `be_shocked`, `trip` and others are only other skills in a row. They are unfolded before checking, and every part is reported.

Head turns: `head_yaw` is relative to the body (`body_yaw + head_yaw` = where the face points, 0 = front), `head_roll` leans it to a shoulder. A body lists the angles its head is drawn from in `head_views`; `look_side`, `shake_head`, `tilt_head`, `look_at_camera` and `look_over_shoulder` are refused (`NEEDS_VIEW`) without them.

Talking to the camera: `{ do: "look_at_camera", keep: true }` holds the head there under any other goal until `look_ahead`. In a face script `loud` scales how far the mouth opens. A renderer that sees the front of the face should show a nod as the face moving down, not as the head tipping over.

Facing the viewer: `face_viewer` turns the body as far to the camera as it is drawn (the largest `body_views`: 45 = halfway, 68 = nearly front, `body_yaw` 22) for idle, talk and gestures; anything that walks, sits, takes or dances turns back to the side by itself. In this stance gestures use their own arm poses (`OPEN`, `TALK_OPEN` in `src/gestures.ts`) and the extension channels `x_arm_l_out`, `x_arm_r_out`: degrees the upper arm opens to the side. A renderer projects the limbs; `body.body_views` says that the character is drawn this way.

## A short from sentences (`src/short.ts`)

`readShort(text)` reads sentences with a mood in brackets, in English or Albanian; `planShort(short, body, gaits, seed)` returns body and face frames, captions and shots. Nothing is set by hand: the mood gives the feeling, the loudness and the gesture; the length of the sentence decides whether the hands go on talking after it; a gesture that stays in front of the body allows a close shot, a wide one is shown from further away and the camera comes closer for the words. A line is never cut short by the next one. The renderer opens the picture as far as the arms need.

What she does can be written in braces: `Pse djersitemi kur kemi vapë? {vjen, fshin djersën} (kurioze)`. It takes the place of the gesture of the mood. `DOES` lists the words in both languages. `comes` (first line) and `leaves` (last line) need a place with depth (`DEEP`: the park) and a body drawn walking from the front and from behind: the film begins when she is already on her way and speaking, the first distance is worked out from the length of the words and the gesture, and both walks have a still shot of their own (`walk`). A movement made of key poses must be given to `planShort` and be `approved`.

It follows fixed rules and does not understand the text. Limits: 10 lines of 140 characters, one character, standing; the mouth is timed from the spelling.

`talk` has `near: true`: hands stay in front of the body. The open arm poses are narrower than before, for a phone screen.

`Place:` / `Vendi:` names a background (`PLACES`), and a thing in square brackets at the end of a sentence (`THINGS`) is held up while the line is said: `Keep a notebook by your bed. [notebook] (confident)`. The gesture is `show`; `plan.things` says what is in the hand and when. A thing is in the hand as soon as the picture changes, stays up from line to line, and the picture changes before the arm goes down. What has no drawing is refused by name. The person marks the line; the text is not searched for things.

Finer faces: `curious`, `confused`, `worried`, `proud`, and `look` in a `FaceScript` for a glance to one side. Two things have no action unit in the contract and use extension channels: `x_brow_one` (one raised brow) and `x_mouth_side` (a crooked mouth); `x_look` is the glance. A character without these drawings keeps the nearest face it has. In a short she glances at what she shows.

Turned to the viewer (`face_viewer`, or after walking towards them) the face looks at them by itself; `look_side`, `tilt_head` and the like lead it away for their own time.

## Depth (`src/stage.ts`)

A scene may have distance: `go` takes `z` (0 = the plane where everything happens, positive = further away), a prop may have `z`, and `perform` takes the starting `z` as its last value. The skills still know only a line; a layer lays that line slanted into the world (`root.z`, `root.way`). A body drawn from the side walks at most `STEEP` = 32 degrees into the picture; steeper is refused with `NEEDS_VIEW`. Without any `z` nothing changes.

`stage.ts` is the camera: `see` puts a point on the screen, `order` says who is drawn first, `stand` gives the size and place of the hip and turns the legs so that each foot lands on its own point of the floor. A walk into the picture slides no more than the same walk along it (`test/depth.test.ts`).

Towards the viewer and away: a body whose `body_views` has 90 (drawn from the front, walking) or -90 (from behind) may go straight in depth, up to 16 degrees off the line. A place that is deep and to the side is reached in two parts: first straight, then slanted at 27 degrees, seen from the side. `body_yaw` is then 1 (front) or 179 (behind) with the sign of the side it came from. `seenFrom` tells the renderer which body to draw, and `strides` gives it both legs as the camera sees them: knee, ankle, how low heel and toe are, and which leg is nearer. After arriving at the front the character may talk or wave at once; anything else turns it to the side first.

Not there: a body drawn between the side and the back, so turning away is quick; walking at 33 to 73 degrees in one line; a camera that turns; characters that avoid each other; a thing in the hand while walking straight in depth is not drawn yet.

## New movements from key poses (`src/moves.ts`)

A movement that is not in the library is described by 1 to 12 poses and learnt: `engine.learn(move)`, then `{ do: "play", move: "wipe_forehead" }`, also over a walk (`with`). A pose says where a hand is, not joint angles, so one file serves every body, from the side and turned to the viewer (which needs `body.front`).

```json
{ "name": "wipe_forehead", "says": "fshin djersën nga balli", "poses": [
  { "t": 0.55, "lead": { "at": "forehead", "side": 0.09 }, "nod": 4 },
  { "t": 1.15, "lead": { "at": "forehead", "side": -0.09 }, "nod": -3 },
  { "t": 1.95, "nod": 9, "shoulders": -0.7 } ] }
```

- `t`: seconds from the start. Two equal poses in a row are a hold. `again: { from, to, times }` repeats a part, `back` = seconds back to rest.
- `lead` = the hand on the viewer's side, `other` = the other one; absent = it hangs. Either `at` (forehead, eyes, mouth, chin, ear, head, chest, belly, hip, shoulder) with `side`, `up`, `off` in legs, or `reach: [forward, up, side]` from the shoulder in lengths of the arm. `wrist` and `elbow` in degrees.
- `hand`: relaxed, open, fist, point. `lean`, `nod`, `turn`, `tilt` in degrees; `shoulders` -1..1; `crouch`, `shift` in legs. `sitting: true` when it can be done seated.

Checked and put right (`repairs` says what): a joint faster than a person gets more time; a body out of balance moves its hips. Refused, with the number of the pose: a place the arm cannot reach, a joint past its range, a hand that would go through the head, a body that would fall. The files in `library/moves` are tested on both bodies, both directions and both views. `approved` is set by a person who has seen it; the engine does not judge whether a movement looks like what was asked.

Not there: poses for the legs (kneel, kick, climb), two hands on one thing, a touch on another person, an automatic call to an AI. The poses of the first three moves were written by Claude in a conversation.

## From a story to a proposal (`src/story.ts`)

`interpret(ask, { story }, stage)` turns a topic or a whole story into a proposal: what it understood, the place, the sentences with mood, movement and thing, the reason for each, how long the film would be, `cannot` (what the story has and a short cannot show, and what happens instead) and `claims` (facts, with `sure: false` for what a person should check). `proposal.text` is the ordinary text of a short; a person changes it and approves it, and only then it is filmed. Nothing is filmed from here.

`ask` has the shape of `Llm` in `ai-worker/src/llm.ts`. The model gets only what this character can really do (`whatCan`: approved movements, drawn views). Its answer is checked by shape, by really planning the film, and by rules of taste (opening, moods, length, language, numbers); what is wrong goes back to it, at most twice. If the last answer still cannot be planned, `StoryError` says why; if it only breaks rules of taste, the best one is returned with its `issues`. `beyond(story)` is a list of our own for the usual things that cannot be shown (running, sitting, a second person, an animal, night ...), so that a model that forgets one is asked again.

`tools/story.ts` runs it with the studio's model. It was started here only up to the missing key: no real model has answered through it yet. The three stories of the demo were answered by Claude in a conversation, to exactly the request that this code writes.

Not there: an own story with scenes and several characters (everything is told by one person who speaks to the viewer); a check whether the words are true; a judgement whether the film is good.

## Two people in one scene (`src/scene.ts`)

```
Place: park
1. Arta: I have lost my phone! {comes} (worried)
2. Burri: What are you looking for? {comes} (curious)
3. Arta: Have you seen my phone? (worried)
4. Burri: No, I have not. {shrugs} (calm)
5. Arta: It was in my pocket! [phone] (surprised)
6. Arta: So check your pocket first! {to the viewer} (happy)
```

`readScene(text, cast)` reads it, `planScene(scene, cast, gaits, seed, moves)` gives one body per person, captions, shots and things. It is the form of a short with the name of the speaker in front, and uses the same moods, movements and captions. Each `Player` has a body and `leg`, its size against the first one. `planShort` is unchanged.

- Place: who speaks first stands left, the other one `APART` = 1.08 legs to the right. Whoever has `{comes}` waits outside the picture and speaks on the way in; the first one may come from the depth when drawn for it. `{leaves}` in the last line of a person: to the side, or away from the viewer in the last line of the scene.
- Turning: to each other when both are there; to the viewer when alone, with a thing in the hand, or with `{to the viewer}` / `{nga kamera}`. Somebody without a front drawing is refused for these, by name.
- The listener turns to the speaker, takes over a feeling (`ANSWER`) and nods or starts back when there is time. Nobody speaks before the other one has ended.
- Gestures beside somebody are the compact ones (`BESIDE`); no hand gets near the other body, and none covers the speaking mouth.
- Camera: both when somebody comes, after three pictures of one person, and in the last line; otherwise the one who speaks.

The two bodies follow one clock and do not know of each other. Not there: more than two people, touching or handing over in a scene written as text, interrupting, walking together, a person who is there but never speaks, the interpreter (`story.ts`) does not propose scenes yet.

## Out of the pocket, and searching

`[phone from the pocket]` / `[telefon nga xhepi]` in a short or a scene: the hand goes into the pocket, feels for the thing, takes it out and holds it up; the first word comes when it is out, and the picture is hers from the start of the movement. Only things in `SMALL` (phone, pencil), only turned to the viewer. `{searches}` / `{kërkon}`: she looks to both sides, feels her trousers and opens her hands.

Both are key-pose moves in `library/moves` (`take_from_pocket`, `search`) and wait for approval: until a person sets `approved`, a text that asks for them is refused. New for every move: the place `pocket` (a hand goes in and out of it from above, `up` at least 0.2, else refused), `glance` for the eyes, `holding(move, sec)` for a last pose that stays. While a hand is inside, the frame carries the extension channel `x_pocket_l` / `x_pocket_r`: the renderer hides what lies below the edge of the pocket. A thing appears while the hand is hidden, so it never comes out of nothing.

Not there: taking a thing out seen from the side, putting it back, pockets of the man (he has no front drawing), searching while walking.

## A topic becomes a scene with two people

`interpret(ask, wish, stage)` with `stage.cast` (two `Player`s, the storyteller first) lets the model decide whether one or two people play, who says each line and which lines are meant for the viewer. The proposal then carries `scene`, and its text is the form that `readScene` reads (`writeScene`). Checked by really planning it (`planScene`), and by two more rules of taste: both have at least two lines, nobody speaks more than three times in a row. What only one of them can do goes back to the model with the name. Without `cast` the request to the model is word for word the one from before.

Not there: `tools/story.ts` still asks for one person only; the pocket and searching are offered or named only after approval; no real model has answered yet.

## New movements from words (`src/invent.ts`, stage 4)

`invent(ask, { what: "Arta lidh këpucët" }, { bodies, gaits, moves })` asks a language model for key poses as data and gives back a move, what a viewer must see in it (`look`), what is left out (`cannot`) and what the engine put right. Every answer is made for every body and really performed in both directions; what is wrong goes back to the model, at most twice, with the pose and the reason. The model never gives joint angles. `approved` is always false here: no rule can tell whether a movement looks like what was asked for, a person does. Wishes that key poses cannot do (jumping, lying, kicking, climbing, turning over, walking, touching somebody) are refused before the model is asked, and the model can refuse the rest. `Ask` is the one of the story interpreter.

New for every move, in `moves.ts` and `src/legs.ts`: `kneel` 0..1 (down on one knee: the foot on the viewer's side stays, the other one steps back onto its toes) and the places `knee`, `shoe`, `floor`, found for the pose and the body. Such a move is `low`: seen from the side only (whoever faces the viewer turns first), never on top of another action, and the next action waits until the person stands.

First trial: `library/moves/tie_shoe.json`, not approved. The model's part was played by Claude in a conversation; its first answer was refused ("20% further than the arm is long"), the second one accepted, and after looking at the drawing the answer was tuned by hand (deeper bend, gaze) and the two places moved closer. No real model has answered yet.

Not there: other movements of the legs (kicking, both knees, sitting on the floor), things in the hands (the dog, the flower and the door are not drawn), a look at the drawing by a model.

### Called from a text

A move has `calls`: the words people write in braces, `{lidh këpucët}` or `{ties her shoe}`. `readShort(src, moves)` and `readScene(src, cast, moves)` know them; the model that makes a move also gives its words, and words already in use are refused. All braces of a line are read. A move that nobody approved is refused with the number of the line. A `low` move turns the speaker to the side, is shown from head to feet, and never happens on the way in; in a scene of two it has a picture of its own, and the next one speaks when the first is getting up.

### The interpreter asks for what is missing

With `stage.workshop: { bodies }`, `interpret` may ask for at most two movements a story needs (`needs`): one that waits for a yes, or a new one, which goes through `invent` at once. The proposal then names them in `waits`; they are in the text, but `planShort` and `planScene` refuse the text until a person approves them. A movement that cannot be made ends in `cannot` and the line is told in words. Without `workshop` the request to the model is word for word what it was.

All eleven movements of the library were approved by the product owner on 2026-12-25. New ones start with `approved: false`.

## Into a film of ERKASA (phase 5)

Two steps, both in the acting layer; the Character Runtime only carries out what they write.

1. `src/drawn.ts`, `drawAll(frames, body, look, camera?)`: from what a body does to what is drawn of it. It picks the drawings (`faces`, hands, the picture of the sleeve and of the elbow, the shoe) and says where the joints are seen when the body faces the viewer or walks towards him. `Look` comes with the package of the character (`reports/look.json`). Drawings are numbers in channels like `x_front_up`, `x_side_hand_r`; -1 is none.
2. `src/tracks.ts`, `toTracks(frames, controls, placing)`: the frames as `erkasa.render/1` sample tracks (`root.x`, `root.y`, `root.scale`, `channel.<id>`), one value for each frame of the film. A channel the character does not have is left out and named in `lost`; a value outside its range is refused with the moment. In a place with depth, `view` is its camera and says where somebody is seen and how big.

Tried: Arta with ten views (side, half turned, front, walking to the viewer, from behind; each looking right and left) and the man from the side, as `erkasa.character/1` packages made by a program from their drawings. Both pass the self-check of the Library, but are trials: `pending`, `technical_test`, not in it.

3. `src/film.ts`, `toFilm(plan, lines, lang, place, cast)`: a whole short as data for the stager (`erkasa.acted/1`): tracks, the ground under everybody, words with their moments, shots, and what is held up when (`things`) and which hand is in a pocket (`pockets`). Only the views from the front have a drawing for that; anything else is refused with the moment.

From a text to a film, without the trial renderer:

```
pnpm exec tsx motion/tools/film.ts text.txt cast.json library/places/park/1/place.json acted.json
pnpm --filter @erkasa/stager short <name> <acted.json> <root> library/places/park/1 <character or thing folder>...
```

The stager (`stager/src/short.ts`) puts place, shadows, people, camera (`framing.ts`) and captions (`phrases.ts`) into a Render Package. The Gate checks it, and the film engine draws the characters with their Runtime (`film/src/package/character.ts`), in flat scenes only. The Gate refuses a character or a place that is not approved, and that is how it stays. Places: the park and the living room as drawings, the bedroom as a picture (`library/places/build.py`); things: phone, notebook, open notebook, pencil (`library/things/build.py`). The thumb over a thing and the cloth over a hand in its pocket are cut out of the character's own drawing and come with its package (`reports/look.json`, `front.hold`).

## The body and the things of the world (`src/contact/`)

An interaction is **data**, not an animation: which hand holds what, which part of a thing has which relation to what, stage after stage (`library/programs/*.json`, `erkasa.interaction-program/1`). No angles, no coordinates of the body, no seconds.

- `program.ts`: the closed list of relations (`hold`, `rest`, `touch`, `slide`, `roll`, `turn`, `insert`, `hit`, `above`, `level`, `pour`), `check` (refuses a wrong program with a reason) and `plan` (tries places to stand, lays the program out in time, keeps the calmest solution, refuses with `OUT_OF_REACH`).
- `solve.ts`: hips, trunk, both feet, both hands and all things are solved together for the whole action (least squares over all frames). It does not know what the action is. Contacts first, then the limits of the joints, balance, calm.
- `act.ts`: the solution as channels for the Character Runtime; the eyes go ahead of the hand, effort shows in the face.

General rules that every program gets: heavy things are lifted over the head before a blow, low work is reached with the back and not only with the knees, the hands pass in front of the body, what lies on a thing is kept level on the way.

`paint_wall`, `drive_chair_leg` and `dig_hole` were used to build the solver. `split_log`, `water_plant` and `saw_log` were written afterwards, only as programs: all three were solved at once, but `split_log` looked wrong until the first two rules above existed. **A small miss in numbers does not mean that it looks right; somebody has to look.**

**Walking** (`walk.ts`) is contacts with the ground: a stage with `go: "axe.middle"` walks to where that can be worked on. Steps, tools and work are solved as one movement, so the hand reaches while the last step lands. The distance is chosen for every place alone. A thing that was put on (`rest`) or into (`insert`) something stays there when the hand has left. `scene_split_wood` and `scene_water_plant` are whole scenes: in, take, work, put away, out. With the heel up the stiff shoe stands on its tip, not on the ball (changed for the older programs too).

**Sitting, kneeling, the person itself.** `["hips", "rest", "chair.seat"]` sits, `["knee", "rest", "ground"]` kneels on one knee; sitting down and getting up are written in by `settle`. Things are brought to `mouth`, `ear`, `eyes` (where one reads) and `lap`; pouring into the mouth is drinking.

**Turning around.** The solver always walks forward. When the next thing is behind (or a chair looks the other way) the world is folded over the place where the person turns (`Fold`): the way back is the way on. Things that nobody holds are elsewhere from that frame on, things in the hand turn with the person. `act` gives real places again, with `face`, `head` and `mirror`. The hand that is near stays the near one after a turn: a right hand becomes a left one, as in most drawn films.

Limits: side view only; a turn is three frames of narrowing on each side, there is no front view in between; hands have three drawings; the pictures of the worlds are not part of this package; no program has been approved (`approved: false`); programs were written by hand, not yet by a language model. A plan takes 4 to 13 s, a whole scene of 20 s about 20 s.

### From a sentence (`src/contact/write.ts`)

`contact.write(ask, "Nora fshin dyshemenë me fshesë.", { nora: body })` asks a language model which things there are (pieces, sizes in centimetres, where they are held and where they work) and what touches what, stage by stage. The model never describes the body. Its answer is checked in three steps: the form; the logic a stage hand would notice (nothing is let go in the air, a hand is empty before it takes the next thing, one goes to a seat before sitting on it, what is high and thin does not stand alone, what lies has its middle on something); and a real plan for every body. What is wrong goes back with the reason, at most twice. Climbing, running, jumping, lying down, a second person and the like are refused before the model is asked. The result (`erkasa.action/1`) is never approved here.

`tools/action-picture.ts` draws the described things and a plain set in the style of the characters; `tools/action.ts` makes a film from one sentence with the model of the studio. From the root: `pnpm action "Mira fshin dyshemenë me fshesë."` (needs `ANTHROPIC_API_KEY` in `.env` and FFmpeg), or without a key `pnpm action --answer motion/test/actions/book2.json "Mira vendos librin në raft."`. The result lies in `storage/actions/`. `demo/mira` is the approved `chr_mira@1`.

First trial (2026-12-31), six sentences written before the answers: a nail in the wall, a broom, a soup, a book on a shelf, a cart, sitting down. The last two are refused with a reason. Of the four others two were solved at once; the other two were stopped by a fault of the solver (a tool that came from above jumped onto its face), not of the answer. After looking, the rules about falling over, going in and out from above and a solid floor were added; with them three of four needed a second answer. **The part of the model was played by Claude, who also wrote the engine: how often a real model succeeds is not known.** `test/actions/` holds the answers.

Second trial, the same way (sitting, kneeling, turning): coffee at a table, a book in an armchair, a flower in the ground, a phone call, a can that is brought back. The answers were not changed after the first try; what failed or looked wrong (the hand over the face at the phone, the reach to the ground while kneeling, the head that left the neck while turning) was put right in the solver and the picture. All five are solved for three bodies, four of them also for the body of the tests.

### From a story to a short (`src/contact/tell.ts`)
A topic or finished sentences become an upright film in which somebody does something in every sentence. `tell` asks the model for scenes (one visible action each, with 1 to 3 sentences) and lets `write` turn every action into things and contacts; a scene in the same place gets the things of the scene before, as they were left (`left`). `cut` is code: it takes the length of the sentences, shows for each the stage it belongs to, cuts the walking in between, and never runs back. `camera` has three sizes (whole, half, near), stands still while the work stays in one place, and gets wider when a hand or a tool would be cut off. `feel` of every sentence chooses the drawn face. The captions are those of the studio, timed as if there were a voice.

`tools/story-picture.ts` draws it, `tools/story-film.ts` makes the film (1080x1920). From the root: `pnpm story "Pse e shtyjmë një faqe të vetme"`, `pnpm story --script fjalite.txt` (one sentence to a line, no word is changed), or without a key `pnpm story "putting off one small page" --answers motion/test/stories/page.json`. The result lies in `storage/stories/`.

Limits: one person, seen from the side; no voice; the plain trial set, not the worlds of the studio; it does not go through the Stager and the Gate yet, because a held thing has to lie between the body and the near arm and the contract draws an actor in one layer. The stored answers were written by Claude; no other model has been tried. Drawing takes several times longer than the film lasts. Nothing is approved.
