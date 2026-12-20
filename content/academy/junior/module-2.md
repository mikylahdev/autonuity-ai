---
{"id": "junior-m2", "number": 2, "title": "Truth and evidence", "objective": "Check an AI answer against sources and mark what needs checking."}
---
## Lesson: Sounding right is not the same as being right
{"id": "junior-m2-l1", "minutes": 12, "objectives": ["Explain why an AI answer can sound sure and still be wrong", "Compare an AI answer with two sources"], "evidence": ["what-is-ai", "unesco-ai-ethics"]}

### Learn
AI chatbots write answers that **sound** confident and well written. But sounding right is not the same as **being** right. A chatbot predicts likely words. Sometimes it mixes up facts, or makes up details that sound real.

A good detective checks a claim against **sources**: places the information comes from, such as an official website, a book, a sign or a person who knows. Good sources say who made them and are close to the facts.

When you compare an answer with sources, each part can:

- **match** the sources,
- **disagree** with the sources, or
- **need checking**, because the sources don't say.

### Example
Mei asks a fictional chatbot, **AskOwl**, about the Brightwater Library. AskOwl says: "Brightwater Library opens at 9 a.m. every day, including Sundays. It has a 3D printer, and you need a library card to borrow books."

Mei checks two sources. The library's own website says: "Open Monday to Saturday, 9 a.m. to 5 p.m. Closed Sundays. Free library cards for all residents." The poster on the library door says: "Borrowing needs a library card. Ask about our new robotics club!"

The opening time matches, but "including Sundays" is wrong. The library card part matches. And neither source mentions a 3D printer, so that **needs checking** before Mei tells anyone.

### Try it
```sort
prompt: Compare each part of AskOwl's answer with the two sources.
source: Brightwater Library website | Open Monday to Saturday, 9 a.m. to 5 p.m. Closed Sundays. Free library cards for all residents.
source: Poster on the library door | Borrowing needs a library card. Ask about our new robotics club!
categories: match = Matches the sources | wrong = Disagrees with the sources | check = Needs checking
- "Opens at 9 a.m." -> match | The website says 9 a.m.
- "Open every day, including Sundays" -> wrong | The website says it's closed on Sundays.
- "It has a 3D printer" -> check | Neither source mentions a 3D printer. It might be true, or AskOwl might have made it up.
- "You need a library card to borrow books" -> match | The poster says so.
- "Library cards cost 10 dollars" -> wrong | The website says cards are free for residents.
```

### Check
```choice
prompt: Neither source mentions a 3D printer. What should Mei do?
- Tell her friends the library has a 3D printer | AskOwl might have made it up. Check first.
* Treat it as unconfirmed until she finds a source, for example by asking the librarian | Yes. When sources don't say, it needs checking before you rely on it.
- Decide it's false | The sources don't say it's false either. It's unconfirmed, so check.
```

### Remember
- AI can **sound** sure and still be **wrong**.
- Compare answers with **sources**: match, disagree or **needs checking**.

## Lesson: Spotting misinformation
{"id": "junior-m2-l2", "minutes": 12, "objectives": ["Recognize warning signs in a post before sharing it", "Choose to check before sharing"], "evidence": ["unesco-ai-ethics"]}

### Learn
**Misinformation** is false information, often shared by people who think it's true. **Disinformation** is false information spread on purpose.

Warning signs in a post:

- **No source**: it doesn't say where the information comes from.
- **Hurry**: "Share now before it's deleted!"
- **Big feelings**: it tries to make you shocked, scared or angry.
- **Too good or too strange** to be true.
- **Edited or AI-made pictures** that look a little off.

Before you share, **pause** and check a source you trust.

### Example
Kofi sees a post in a group chat: "BREAKING: Brightwater School is closed all next week because of a giant snowstorm!! Share with everyone NOW!" It has a picture of a snowy school.

Kofi pauses. The post has no source, it's pushing him to hurry, and the picture shows a school that doesn't look like Brightwater. He checks the school's website: there's no closure. He doesn't share it, and tells the group where he checked.

### Try it
```inspect
prompt: Read the post. Flag every part that is a warning sign.
view: list
flag_label: Warning sign
- "BREAKING!!" in capital letters | flag | Shouting and drama are trying to give you big feelings.
- "Share with everyone NOW!" | flag | Pushing you to hurry stops you from checking.
- No link to the school or any news source | flag | Without a source, you can't tell where it came from.
- A picture of a snowy building that doesn't look like your school | flag | Pictures can be from somewhere else, or made by AI.
- The post is in your class group chat | ok | Where it was posted doesn't make it true or false. Friends can share misinformation by mistake.
```

### Check
```choice
prompt: A shocking post says "Share before it's deleted!" What should you do first?
- Share it, just in case | Sharing spreads it, even if it's false. Check first.
* Pause, and look for a source you trust | Yes. A trusted source, like the school's website, can tell you if it's real.
- Add an angry comment | Big feelings are what the post wants. Pause and check.
```

### Remember
- Warning signs: **no source, hurry, big feelings, too strange to be true, odd pictures**.
- **Pause, check, then decide** whether to share.

## Practice: Fact detective
{"id": "junior-m2-p", "minutes": 8}

AskOwl answers a question about Brightwater's spring fair. Be the detective.

```sort
prompt: Check each part of AskOwl's answer against the two sources.
source: School newsletter | The spring fair is on Saturday, May 9, from 10 a.m. to 2 p.m., in the school field. Tickets for games are 1 dollar each.
source: Message from the fair committee | If it rains, the fair moves into the gym. Volunteers, please sign up by Friday.
categories: match = Matches | wrong = Disagrees | check = Needs checking
- "The fair is on Saturday, May 9" -> match | The newsletter says so.
- "It starts at noon" -> wrong | The newsletter says 10 a.m.
- "If it rains, it's cancelled" -> wrong | The committee says it moves into the gym.
- "There will be a petting zoo" -> check | Neither source mentions a petting zoo.
- "Game tickets cost 1 dollar" -> match | The newsletter says 1 dollar each.
```

```choice
prompt: What did this practice show about AskOwl's answer?
* Some parts were right, some wrong, and some unconfirmed, so it's worth checking every important detail | Yes. An answer can be partly right. Check the parts that matter.
- AskOwl is always wrong | It got several things right. The lesson is to check, not to ignore it.
- AskOwl is always right | It made two mistakes and one unconfirmed claim.
```
