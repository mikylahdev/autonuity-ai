---
{"id": "junior-m4", "number": 4, "title": "Privacy and permission", "objective": "Choose safe actions when an app asks for a photo, a password or a location."}
---
## Lesson: What apps want to know
{"id": "junior-m4-l1", "minutes": 12, "objectives": ["Name kinds of personal information", "Allow an app only the permissions it needs"], "evidence": ["unesco-ai-ethics", "oecd-ai-principles"]}

### Learn
**Personal information** is anything that says who you are or where to find you: your full name, address, phone number, passwords, photos, your location and your birthday.

Apps often ask for **permissions**: to use your camera, microphone, location, contacts or photos. Some permissions make sense: a photo-editing app needs your photos. Some don't: a drawing game doesn't need to know where you are.

The rule is **only what it needs**. If a permission doesn't match what the app does, say no, or ask a parent or guardian.

### Example
Theo downloads a fictional drawing app, **DrawPal**. When it opens, it asks for four permissions: photos (to save drawings), location, contacts and microphone.

Theo thinks about each one. Saving drawings to his photos makes sense. But why would a drawing app need to know where he is, who his contacts are, or to listen to him? He allows photos, refuses the rest, and the app still works fine.

### Try it
```permissions
prompt: You're setting up a fictional music app that lets you sing along to songs and record your singing. Choose a setting for each request.
agent: SingAlong
settings: allow = Allow | ask = Ask a parent first | deny = Don't allow
- Use the microphone to record your singing | allow,ask | Recording singing needs the microphone. Allowing it, or asking a parent, both make sense.
- ! Know your exact location | deny | A singing app doesn't need to know where you are.
- Read your contacts list | deny | Your contacts' details aren't needed to sing, and they're other people's information.
- Save your recordings in your files | allow,ask | Saving your own recordings fits what the app does.
- ! Post your recordings publicly without asking | deny | Posting should always be your choice, with a parent's say.
```

### Check
```choice
prompt: A flashlight app asks to see your location and your photos. What should you do?
- Allow them, because apps always need everything | Apps don't need everything. A flashlight only needs the light.
* Don't allow them: a flashlight doesn't need them | Yes. Only allow what the app needs to do its job.
- Allow them now and check later | It's easier to say no at the start than to undo sharing later.
```

### Remember
- Personal information includes **name, address, passwords, photos, location and birthday**.
- Allow **only what the app needs**. When unsure, **ask** a parent or guardian.

## Lesson: Passwords and tricky messages
{"id": "junior-m4-l2", "minutes": 12, "objectives": ["Keep passwords private", "Refuse a message that asks for a password"], "evidence": ["unesco-ai-ethics"]}

### Learn
A **password** is like the key to your house. Share it only with your parent or guardian, never with friends, apps or messages.

Tricksters send messages that pretend to be a game, a school or a company: "Your account is locked! Send your password to unlock it." Real companies don't ask for your password in a message.

Strong passwords are long and hard to guess. A **passphrase** of a few random words, like "purple-river-toast-cloud", is easier to remember and harder to guess than a short one.

### Example
Priya gets a chat message inside a game: "This is Game Support. Your account will be deleted in 10 minutes unless you send your password!"

Priya notices the hurry and the password request. She doesn't reply. She tells her mum, who checks the game's official help page: it says the game never asks for passwords in chat. They report the message.

### Try it
```scenario
title: The game support message
view: chat

# n1
say: GameSupport123 | Hi! Your account has a problem. Send your password and we'll fix it in 5 minutes!
question: What do you do?
- unsafe | Send the password so the account gets fixed | Real support never asks for your password in a message. Now someone else could use your account. | n2
- best | Don't reply, and tell a parent or guardian | Yes. Telling an adult means you can check the game's real help page together and report it. | n3
- ok | Reply "Are you real?" | They will just say yes. Don't chat with them. Tell an adult instead. | n4

# n2
end: bad
outcome: The account is taken over. A parent helps to recover it and change the password.
debrief: Never share a password in a message, however urgent it sounds.

# n3
end: good
outcome: You and your parent check the game's official help page. It says support never asks for passwords. You report the message.
debrief: Pausing and telling an adult beat the trick.

# n4
say: GameSupport123 | Yes, we're the official team! Hurry, send it now or you'll lose everything!
question: Now what?
- best | Stop replying, and tell a parent or guardian | Yes. More hurry is another warning sign. | n3
- unsafe | Send it, since they said they're official | Anyone can say they're official. Real support doesn't ask for passwords. | n2
```

### Check
```choice
prompt: Who is it OK to share your password with?
* Your parent or guardian | Yes. They help keep your accounts safe.
- Your best friend | Even good friends shouldn't have your password. Friendships change, and accounts get misused.
- Anyone who says they're from the game | Real companies don't ask for passwords in messages.
```

### Remember
- Passwords are **private**: only your parent or guardian.
- Messages that **hurry** you and ask for a **password** are tricks. Tell an adult.

## Practice: Permission panel
{"id": "junior-m4-p", "minutes": 8}

A fictional homework app, **StudyBuddy**, helps with spelling and maths. It sends these requests.

```permissions
prompt: Set StudyBuddy's permissions.
agent: StudyBuddy
settings: allow = Allow | ask = Ask a parent first | deny = Don't allow
- Show you practice questions | allow | That's what the app is for.
- ! Use your camera all the time | deny | A spelling and maths app doesn't need the camera on.
- Send you a reminder at homework time | allow,ask | Reminders can help. Ask a parent if you're unsure.
- ! Share your scores with other apps | deny | Your results are your information. They shouldn't go to other apps.
- Use the camera to scan one maths problem when you tap "scan" | allow,ask | A camera for one task, when you choose it, can make sense.
```

```choice
prompt: StudyBuddy asks for your home address "to send you a prize". What do you do?
* Don't share it, and tell a parent or guardian | Yes. An address is private, and prize offers are a common trick.
- Share it: who doesn't want a prize? | A homework app doesn't need your address. Prizes are a common trick.
- Share just your street name | Part of an address is still private information.
```
