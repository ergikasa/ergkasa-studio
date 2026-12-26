# Register of skills

Written by `npm run register` from `src/skills.ts`; do not edit. tested: 68 · partial: 13 · missing: 17 · impossible: 6.

The engine carries out only `tested` and `partial` skills. Any other request is refused with a reason before a frame is made.

| Skill | Status | Group | Can / needs | Gap or reason |
|---|---|---|---|---|
| `idle` | tested | body | sitting |  |
| `move` | tested | body |  |  |
| `go` | tested | body |  |  |
| `stop` | tested | body |  |  |
| `bend` | tested | body |  |  |
| `jump` | tested | body |  |  |
| `sit` | tested | body |  |  |
| `stand_up` | tested | body |  |  |
| `face_viewer` | tested | body |  |  |
| `face_side` | tested | body |  |  |
| `dance` | tested | body | 2 free hands |  |
| `pick_up` | tested | objects | 1 free hand; drawings: grip |  |
| `put_down` | tested | objects | drawings: grip |  |
| `give` | tested | objects | drawings: grip |  |
| `receive` | tested | objects | 1 free hand; drawings: grip |  |
| `point` | tested | objects | drawings: point |  |
| `wave` | tested | gestures | sitting; over another movement; 1 free hand; drawings: open |  |
| `clap` | tested | gestures | sitting; over another movement; 2 free hands; drawings: open |  |
| `cross_arms` | tested | gestures | sitting; over another movement; 2 free hands |  |
| `shrug` | tested | gestures | sitting; over another movement; 2 free hands; drawings: open |  |
| `nod` | tested | gestures | sitting; over another movement |  |
| `talk` | tested | gestures | sitting; over another movement; 1 free hand; drawings: open, point |  |
| `react` | tested | emotions | sitting; over another movement |  |
| `play` | tested | gestures | sitting; over another movement |  |
| `show` | tested | gestures | sitting; over another movement; 1 free hand; drawings: open |  |
| `raise_hand` | tested | gestures | sitting; over another movement; 1 free hand; drawings: open |  |
| `lower_hand` | tested | gestures | sitting |  |
| `look_ahead` | tested | head | sitting |  |
| `open_arms` | tested | gestures | sitting; over another movement; 2 free hands; drawings: open |  |
| `hands_on_hips` | tested | gestures | over another movement; 2 free hands |  |
| `shake_fist` | tested | gestures | sitting; over another movement; 1 free hand; drawings: fist |  |
| `reach_forward` | tested | gestures | sitting; over another movement; 1 free hand |  |
| `reach_back` | tested | gestures | sitting; over another movement; 1 free hand |  |
| `beckon` | tested | gestures | sitting; over another movement; 1 free hand; drawings: open |  |
| `shake_head` | tested | head | sitting; over another movement; head at 45, 90 degrees |  |
| `tilt_head` | tested | head | sitting; over another movement; head at 45 degrees |  |
| `look_at_camera` | tested | head | sitting; over another movement; head at 45, 90 degrees |  |
| `head_drop` | tested | head | sitting; over another movement |  |
| `head_raise` | tested | head | sitting; over another movement |  |
| `head_recoil` | tested | head | sitting; over another movement |  |
| `excited` | tested | emotions | sitting; over another movement; 1 free hand; drawings: fist |  |
| `frustrated` | tested | emotions | sitting; over another movement; 1 free hand |  |
| `nervous` | tested | emotions | sitting; over another movement; 2 free hands |  |
| `confused` | tested | emotions | sitting; over another movement; 1 free hand |  |
| `confident` | tested | emotions | over another movement; 2 free hands |  |
| `disappointed` | tested | emotions | sitting; over another movement |  |
| `exhausted` | tested | emotions | sitting; over another movement |  |
| `curious` | tested | emotions | sitting; over another movement; 1 free hand |  |
| `relieved` | tested | emotions | sitting; over another movement; 1 free hand |  |
| `think` | tested | social | sitting; over another movement; 2 free hands |  |
| `listen` | tested | social | sitting; over another movement; 2 free hands |  |
| `apologize` | tested | social | sitting; over another movement; 1 free hand |  |
| `call_out` | tested | social | sitting; over another movement; 1 free hand; drawings: open |  |
| `wait` | tested | social | over another movement; 2 free hands |  |
| `greet` | tested | social | 1 free hand; drawings: open |  |
| `farewell` | tested | social | 1 free hand; drawings: open |  |
| `explain` | tested | social | 2 free hands; drawings: open, point |  |
| `argue` | tested | social | 1 free hand; drawings: open, point, fist |  |
| `celebrate` | tested | social | 2 free hands; drawings: open, fist |  |
| `be_shocked` | tested | social | drawings: open |  |
| `step` | tested | body |  |  |
| `dodge` | tested | body | over another movement |  |
| `flail` | tested | body | over another movement; 2 free hands; drawings: open |  |
| `hop` | tested | body |  |  |
| `stumble` | tested | body | 2 free hands; drawings: open |  |
| `drink` | tested | objects | drawings: grip |  |
| `throw` | tested | objects | drawings: grip |  |
| `catch` | tested | objects | 1 free hand; drawings: grip |  |
| `turn` | partial | body |  | goes through the front view without a 3/4 drawing, so it looks like a quick switch |
| `look` | partial | head | sitting | up and down only; to the side there is look_side |
| `handshake` | partial | together | 1 free hand | the script says where and when; nothing brings two characters together by itself |
| `hug` | partial | together | 2 free hands | the script says where and when, and the arms do not press the other body |
| `snap_fingers` | partial | gestures | sitting; over another movement; 1 free hand; drawings: fist | no drawing of the fingers that snap; the fist stands in for it |
| `look_side` | partial | head | sitting; over another movement; head at 45 degrees | only to the side of the camera; the other side needs a head drawn from behind |
| `look_over_shoulder` | partial | head | sitting; over another movement; head at 45, 90, 135 degrees | the shoulders do not turn with the head |
| `double_jump` | partial | body |  | two jumps in a row, not a second push in the air |
| `trip` | partial | body | 2 free hands; drawings: open | a walk that turns into a stumble; no foot catches on a real obstacle |
| `eat` | partial | objects | drawings: grip | no chewing, and the food does not get smaller |
| `drop` | partial | objects | drawings: grip | falls to the floor only, not onto a table |
| `push` | partial | objects | 2 free hands; drawings: open | the body only: no object moves with it |
| `pull` | partial | objects | 2 free hands; drawings: fist | the body only: no object moves with it |
| `climb_stairs` | missing | body |  | feet on steps of different heights |
| `kneel` | missing | body |  | a knee as a support |
| `fall` | missing | body |  | contact of the body with the floor |
| `lie_down` | missing | body |  | contact of the body with the floor |
| `crawl` | missing | body |  | hands as supports |
| `slide` | missing | body |  | a foot that glides on purpose |
| `roll` | missing | body |  | contact of the back with the floor |
| `phone` | missing | objects |  | holding an object at the ear |
| `open_door` | missing | objects |  | an object that turns around an axis |
| `close_door` | missing | objects |  | an object that turns around an axis |
| `write` | missing | objects |  | a pen that follows a line on a surface |
| `lean_on` | missing | objects |  | a hand resting on a surface |
| `facepalm` | missing | gestures |  | a hand on the face |
| `laugh` | missing | emotions |  | a body rhythm with the voice |
| `cry` | missing | emotions |  | tears and hands on the face |
| `high_five` | missing | together |  | a point that two hands hit |
| `kiss` | missing | together |  | two heads that meet |
| `spin` | impossible | body |  | needs views between side and front |
| `thumb_up` | impossible | gestures |  | needs a drawing of the hand with the thumb out |
| `thumb_down` | impossible | gestures |  | needs a drawing of the hand with the thumb out |
| `count_on_fingers` | impossible | gestures |  | needs drawings of single fingers |
| `carry_with_two_hands` | impossible | objects |  | the hands layer solves one hand for one object |
| `type_on_keyboard` | impossible | objects |  | needs drawings of single fingers |

## Level 1: the asked list

80 movements. tested: 58 · partial: 13 · missing: 5 · impossible: 4.

| Group | Movement | Skill | Status |
|---|---|---|---|
| Arms and hands | Wave | `wave` | tested |
| Arms and hands | Point | `point` | tested |
| Arms and hands | Raise hand | `raise_hand` | tested |
| Arms and hands | Lower hand | `lower_hand` | tested |
| Arms and hands | Cross arms | `cross_arms` | tested |
| Arms and hands | Open arms | `open_arms` | tested |
| Arms and hands | Fold arms | `cross_arms` | tested |
| Arms and hands | Hands on hips | `hands_on_hips` | tested |
| Arms and hands | Clap | `clap` | tested |
| Arms and hands | Snap fingers | `snap_fingers` | partial |
| Arms and hands | Thumb up | `thumb_up` | impossible |
| Arms and hands | Thumb down | `thumb_down` | impossible |
| Arms and hands | Shake fist | `shake_fist` | tested |
| Arms and hands | Reach forward | `reach_forward` | tested |
| Arms and hands | Reach backward | `reach_back` | tested |
| Arms and hands | Pick up | `pick_up` | tested |
| Arms and hands | Put down | `put_down` | tested |
| Arms and hands | Push | `push` | partial |
| Arms and hands | Pull | `pull` | partial |
| Arms and hands | Handshake | `handshake` | partial |
| Head | Look left | `look_side` | partial |
| Head | Look right | `look_side` | partial |
| Head | Look up | `look` | partial |
| Head | Look down | `look` | partial |
| Head | Head nod | `nod` | tested |
| Head | Head shake | `shake_head` | tested |
| Head | Head tilt | `tilt_head` | tested |
| Head | Head turn | `look_at_camera` | tested |
| Head | Head drop | `head_drop` | tested |
| Head | Head raise | `head_raise` | tested |
| Head | Look over shoulder | `look_over_shoulder` | partial |
| Head | Head recoil | `head_recoil` | tested |
| Emotional body language | Excitement | `excited` | tested |
| Emotional body language | Frustration | `frustrated` | tested |
| Emotional body language | Anger | `react` | tested |
| Emotional body language | Sadness | `react` | tested |
| Emotional body language | Nervousness | `nervous` | tested |
| Emotional body language | Confusion | `confused` | tested |
| Emotional body language | Surprise | `react` | tested |
| Emotional body language | Confidence | `confident` | tested |
| Emotional body language | Disappointment | `disappointed` | tested |
| Emotional body language | Exhaustion | `exhausted` | tested |
| Emotional body language | Curiosity | `curious` | tested |
| Emotional body language | Relief | `relieved` | tested |
| Dynamic | Jump | `jump` | tested |
| Dynamic | Small hop | `hop` | tested |
| Dynamic | Double jump | `double_jump` | partial |
| Dynamic | Land | `jump` | tested |
| Dynamic | Dance | `dance` | tested |
| Dynamic | Spin | `spin` | impossible |
| Dynamic | Slide | `slide` | missing |
| Dynamic | Trip | `trip` | partial |
| Dynamic | Stumble | `stumble` | tested |
| Dynamic | Roll | `roll` | missing |
| Dynamic | Dodge | `dodge` | tested |
| Dynamic | Recoil | `be_shocked` | tested |
| Objects | Hold object | `pick_up` | tested |
| Objects | Pick up object | `pick_up` | tested |
| Objects | Drop object | `drop` | partial |
| Objects | Throw object | `throw` | tested |
| Objects | Catch object | `catch` | tested |
| Objects | Drink | `drink` | tested |
| Objects | Eat | `eat` | partial |
| Objects | Write | `write` | missing |
| Objects | Type | `type_on_keyboard` | impossible |
| Objects | Open door | `open_door` | missing |
| Objects | Close door | `close_door` | missing |
| Objects | Carry object | `pick_up` | tested |
| Social and narrative | Greeting | `greet` | tested |
| Social and narrative | Farewell | `farewell` | tested |
| Social and narrative | Conversation gesture | `talk` | tested |
| Social and narrative | Explaining | `explain` | tested |
| Social and narrative | Arguing | `argue` | tested |
| Social and narrative | Apologizing | `apologize` | tested |
| Social and narrative | Celebrating | `celebrate` | tested |
| Social and narrative | Reacting to another character | `be_shocked` | tested |
| Social and narrative | Listening | `listen` | tested |
| Social and narrative | Thinking | `think` | tested |
| Social and narrative | Waiting | `wait` | tested |
| Social and narrative | Calling someone | `call_out` | tested |
