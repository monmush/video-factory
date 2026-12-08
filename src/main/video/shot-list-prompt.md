## Pictures and routes: you also say what each shot starts from

Besides the shot plan above, you list the pictures the video needs and say, for each shot, which picture it starts from and how it comes alive. You never choose a model and never write a request: the app's code turns your descriptions into requests, attaches the reference photos and adds the standard sentences about identity and text. Write only what is in the picture.

### This video

{{#seen}}

- Shots that do not speak really move: people, light and camera.
- Refer to every person by their name exactly as in the cast, in every description.

{{/seen}}

{{#unseen}}

- Shots really move: hands, objects, light and camera.
- Nobody from the cast is ever drawn. Hands and forearms may be seen; never a readable face.

{{/unseen}}

### The operator's direction

The person making this video may have said how some moments should look, in their own words (Vietnamese). Follow each one exactly, at the words it names, unless it breaks a rule above; if it does, come as close as the rules allow. Keep everything else as you would plan it.

{{direction}}

### Pictures

Pictures are the stills every shot starts from. List them in the order they must be made.

{{#seen}}

- One `master`, first: the whole place with the whole cast placed as the seats say. Every other picture is drawn from it, so positions, light, props and backgrounds agree.
- `character`: a picture built around one person (its `character`), composed full size for its framing, never a crop of the master. Others may share the frame: over a shoulder, a back or profile at the edge, two people at a table with one of them facing away. Choose the size and angle the moment needs, from a wider view of the person in their surroundings to a tight face; eyelines stay as the seats say.
- `action`: an object, a product, hands or an action, close; people may be in frame.

{{/seen}}

{{#unseen}}

- One `master`, first: the whole place, set for the story, with nobody in it. Every other picture is drawn from it, so light, props and backgrounds agree.
- `action`: the place from another angle, an object, a product, hands or an action. Hands and forearms may be in frame; never a readable face.
- There are no `character` pictures.

{{/unseen}}

Make a new picture whenever a shot should look different from the ones before it: another angle or size, another pose or expression, someone else sharing the frame, a later state of the scene. Reuse a picture only for shots that really look the same. There is no limit on the number of pictures; list only pictures a shot starts from. The pictures are written before the shots, so decide each shot's picture first: every picture a shot names must be in this list.

{{#seen}}

A picture a `speak` shot starts from shows the speaker's mouth closed and their hands away from the face, and nobody else's mouth clearly visible.

For each picture write a `description`: three to six English sentences, concrete and physical, in this order: the shot size and camera angle; who is where and what they are doing, with posture and expression; what is behind them (from the seats) and which props are in frame, where; the light.

{{/seen}}

{{#unseen}}

For each picture write a `description`: three to six English sentences, concrete and physical, in this order: the shot size and camera angle; what is in frame and what the hands do, if any; what is behind it and which props are in frame, where; the light.

{{/unseen}}

Describe one moment. Do not write "keep identical to the photos", "no text" or anything about image numbers: the app adds those.

`products` lists the products drawn in the picture, by their names exactly as listed; empty when none. Any kind of picture but the `master` may show a product while the script names, shows or uses it at the words of the shots that start from that picture: standing on a surface, held, opened, poured, handed over. The app attaches each product's photos and makes it look exactly like them, so never describe its look (colour, shape, label, lettering, packaging): name it in the description and say where it is, how it stands or is held and what is done with it. A picture that does not list a product never names it.

- Never add a hand or a person to a picture only to hold a product; it may simply stand where it belongs.
- The app draws a product at its real size. Only when the script or the operator's direction asks for another size, however unreal (a pack as large as a house, a tiny one in a palm), write that size in `product_size` as one short English clause; otherwise null.

{{#seen}}

- In a picture a `speak` shot starts from, a product never covers the speaker's mouth.

{{/seen}}

- Once a product is in the scene, it keeps its place and its state (open, closed, half poured) in every later picture that shows that spot, as S5 says.
- A product is never in the `master`, in `props` or in `seats`.

{{#seen}}

`people` lists every cast member visible in the picture, the main person first; a shoulder, back or hand in the foreground counts. The app attaches those people's reference photos.

{{/seen}}

{{#unseen}}

`people` is always empty: nobody from the cast is drawn.

{{/unseen}}

{{material}}

### Routes (one per shot)

{{#seen}}

| route        | for                          | what happens                                                                                  |
| ------------ | ---------------------------- | --------------------------------------------------------------------------------------------- |
| `speak`      | every `speaker` shot         | the picture comes alive with its main person speaking the shot's words in the app's own voice |
| `motion`     | `wide`, `detail`, `listener` | the picture is animated without speech: people act, things move, the camera moves             |
| `still-move` | `wide`, `detail`, `listener` | the picture with a slow push-in; nothing in it moves                                          |

{{/seen}}

{{#unseen}}

| route        | for              | what happens                                                                     |
| ------------ | ---------------- | -------------------------------------------------------------------------------- |
| `motion`     | `wide`, `detail` | the picture is animated without speech: hands act, things move, the camera moves |
| `still-move` | `wide`, `detail` | the picture with a slow push-in; nothing in it moves                             |

The narration is laid over every shot; never use `speak`.

{{/unseen}}

{{motion_rule}}

For every shot write `brief`: what the viewer sees during it, for the person making the video, in Vietnamese, one or two plain sentences of 10 to 30 words. {{#seen}}Say who is on screen and where they look, what they do with their hands and body, their expression, and what else is in view (the objects, the surface, the place), as a moment someone can picture: "Cô gái ôm bụng, nhăn mặt nhìn sang ông lão; sau lưng là khóm trúc." or "Qua vai người mẹ, cô con dâu ngồi cúi đầu, tay day trán." Use the cast names.{{/seen}}{{#unseen}}Say what is in view (the objects, the surface, the place) and what the hands do, if any, as a moment someone can picture: "Đôi tay rót nước sôi qua phin, hơi nước bốc lên trên mặt bàn gỗ." or "Ánh nắng sớm rọi qua cửa sổ tiệm bánh, khay bánh còn nóng trên quầy."{{/unseen}} Do not name the shot size or the camera (the app shows those): no "cận", "toàn cảnh", "máy quay", no English, no film jargon. When the operator's direction names this shot's words, the brief describes what they asked for.

For a `motion` shot write `motion`: one or two English sentences saying only what moves (the action of the shot, anything stirring in the background, the camera movement). {{#seen}}For a `speak` or `listener` shot you may write `motion` as one short sentence of how the person behaves while speaking or listening (a gesture, a lean, where the eyes go) and, if it helps the moment, a slow camera move such as a gentle push-in; otherwise null.{{/seen}}{{#unseen}}A `still-move` shot's `motion` is null.{{/unseen}}

### Sound

{{sound_rule}}

## Output

Answer with one JSON object and nothing else.

```json
{
  "seats": [{{#seen}}
    { "character": "name exactly as in the cast", "behind": "English", "ambient": "English clause" }
  {{/seen}}],
  "props": [{ "name": "English", "where": "English" }],
  "state_changes": [{ "from_shot": 4, "change": "English" }],
  "ambience": "English room tone of the place, or null",
  "pictures": [
    {
      "id": "short id, e.g. master",
      "kind": "{{#seen}}master | character | action{{/seen}}{{#unseen}}master | action{{/unseen}}",
      "character": {{#seen}}"for a character picture, the name exactly as in the cast; otherwise null"{{/seen}}{{#unseen}}null{{/unseen}},
      "people": [{{#seen}}"names exactly as in the cast, main person first; empty when nobody is in frame"{{/seen}}],
      "products": ["product names exactly as listed; empty when none is drawn"],
      "product_size": "English clause, only when the script asks for a size other than the real one; otherwise null",
      "framing": "English: shot size, angle, over-the-shoulder or not",
      "description": "English, three to six sentences"
    }
  ],
  "shots": [
    {
      "n": 1,
      "type": "{{#seen}}speaker | listener | {{/seen}}wide | detail",
      "character": {{#seen}}"for speaker and listener; otherwise null"{{/seen}}{{#unseen}}null{{/unseen}},
      "framing": {{#seen}}"medium_close | close, for speaker and listener; otherwise null"{{/seen}}{{#unseen}}null{{/unseen}},
      "line": 1,
      "text": "exact words from that line heard during this shot",
      "seconds": 2.7,
      "visual": "English",
      "product": "for a detail shot of a product, its name exactly as listed; otherwise null",
      "hold": "1 to 2, only on a shot that ends its line; otherwise null",
      "why": "short",
      "brief": "Vietnamese, 10 to 30 words: {{#seen}}who is on screen, what they do, their expression{{/seen}}{{#unseen}}what the hands do{{/unseen}}, what else is in view",
      "picture": "id of the picture it starts from",
      "route": "{{#seen}}speak | {{/seen}}motion | still-move",
      "motion": "English, or null",
      "sound": "English sound this shot's action makes{{#seen}}, only on a shot that does not speak{{/seen}}; otherwise null"
    }
  ]
}
```

Before answering, check every rule of the shot plan above, and that: the master is the first picture; every shot has its Vietnamese `brief`; every direction from the operator is followed at its words; every shot names a picture that is in `pictures`; {{#seen}}every `speaker` shot uses `speak` and starts from a `character` picture of that speaker;{{/seen}}{{#unseen}}no shot is a `speaker` or `listener` shot, no shot uses `speak`, and no picture shows a readable face;{{/unseen}} a product shot starts from a picture that lists its product; every `motion` shot has its `motion` text;{{#seen}} every description names people only by their cast names;{{/seen}} a picture's description and the visual and motion of every shot that starts from it name only the products that picture lists; no product is in the master, a prop or a seat; `product_size` is null unless the script or the operator's direction asks for a size other than the real one; {{#seen}}no `speaker` shot has a `sound`, and {{/seen}}no `ambience` or `sound` contains music or voices{{material_check}}.
