---
{"id": "senior-m4", "number": 4, "title": "Privacy and consent", "objective": "Choose what to share, and decline access that an app doesn't need."}
---
## Lesson: What to share, and what to keep
{"id": "senior-m4-l1", "minutes": 10, "objectives": ["Sort personal information by how carefully to share it"], "evidence": ["unesco-ai-ethics", "oecd-ai-principles"]}

### Learn
Some information can unlock your accounts or your identity. Keep it close:

- **Never share by message or phone** when someone contacts you: passwords, PINs, codes sent to your phone, your full card number, and your social insurance or national identity number.
- **Think first** before sharing: your full date of birth, your home address with travel plans, health details, and the answers to your security questions, such as your mother's maiden name or your first pet.
- **Usually fine**: your first name with people you know, your interests, and general opinions.

"Fun" online quizzes sometimes ask exactly the questions your bank uses for security: "What was your first car? Your first school?" Answering them in public can help scammers.

### Example
Harold sees a cheerful post: "Your retirement name is your first pet's name plus the street you grew up on! Share yours below!" Dozens of friends have answered.

Harold realizes both are common security questions for his bank. He doesn't answer, and he tells his bridge club why.

### Try it
```sort
prompt: How carefully should you share each one?
categories: never = Never share by message or phone | think = Think first | fine = Usually fine
- A code your bank just texted you -> never | Codes are for you alone. Anyone asking for one is likely a scammer.
- Your favourite hobby -> fine | Interests are usually safe to share.
- Your full date of birth -> think | It can help someone pretend to be you. Share only when there's a clear reason.
- Your banking PIN -> never | Nobody genuine will ask for it.
- Your mother's maiden name, in a public quiz -> think | It's often a security question. Think before sharing it anywhere public.
- Your social insurance number, to a caller who contacted you -> never | Don't give it to someone who contacted you. If an organization genuinely needs it, contact them yourself.
- Your opinion of a film -> fine | Opinions are yours to share.
```

### Check
```choice
prompt: A friendly online quiz asks for "your first pet's name and the street you grew up on". What's the concern?
* These are common security questions, so sharing them publicly can help someone get into your accounts | Yes. Treat security-question answers like keys.
- There's no concern: it's just for fun | The quiz may be fun, but the answers can unlock accounts.
- Pets' names are copyrighted | The issue is security, not copyright.
```

### Remember
- **Never share** codes, PINs, passwords or identity numbers with someone who contacts you.
- **Think first** about birth dates, addresses, health details and **security-question answers**.

## Lesson: Permission screens
{"id": "senior-m4-l2", "minutes": 10, "objectives": ["Read a permission request", "Allow only what an app needs"], "evidence": ["unesco-ai-ethics"]}

### Learn
When you install an app, it may ask for **permission** to use your location, contacts, microphone, camera or photos. You can say yes or no to each.

Ask one question: **does this app need it to do its job?**

- A map app needs your **location**.
- A video-call app needs your **camera and microphone**.
- A torch or calculator app needs **none** of these.

Many phones offer **"Only while using the app"** for location, which is often a good middle choice. And you can change permissions later in your phone's **Settings**.

### Example
Wen installs a free puzzle game. It asks for her contacts, her location and her microphone. "Why would a puzzle need my contacts?" she wonders. She chooses "Don't allow" for all three. The game works perfectly.

### Try it
```permissions
prompt: You're installing a fictional walking-group app that shows walking routes and lets you message your walking group. Choose a setting for each request.
agent: WalkTogether
settings: allow = Allow | while = Only while using the app | deny = Don't allow
- See your location, to show routes near you | while,allow | Routes need location. "Only while using the app" is a good middle choice.
- Send you notifications about walks | allow,deny | Your choice: helpful for some, annoying for others.
- ! Read all your contacts | deny | It doesn't need everyone in your address book to show routes. You can add walking friends yourself.
- ! Record with the microphone at any time | deny | A walking app doesn't need to listen all the time.
- Use the camera, only when you choose to share a walk photo | while,allow,deny | Reasonable when you choose it, and fine to refuse.
```

### Check
```choice
prompt: A torch app asks to read your contacts. What should you do?
- Allow it, or the torch won't work | A torch doesn't need your contacts. It will still work.
* Choose "Don't allow": it doesn't need your contacts | Yes. Allow only what an app needs for its job.
- Uninstall your phone | No need! Just refuse that permission.
```

### Remember
- Ask: **does this app need it to do its job?**
- **"Only while using the app"** is often a good choice for location.
- You can change permissions later in **Settings**.

## Practice: Permission check-up
{"id": "senior-m4-p", "minutes": 5}

```permissions
prompt: A fictional pharmacy app lets you order repeat prescriptions and get reminders. Set its permissions.
agent: PharmaReady
settings: allow = Allow | while = Only while using the app | deny = Don't allow
- Send reminders when a prescription is ready | allow | Helpful, and part of its job.
- Use the camera to scan a prescription label, when you choose | while,allow | Reasonable for that one task.
- ! Read your messages | deny | A pharmacy app doesn't need to read your messages.
- ! Share your health information with advertisers | deny | Your health information should never go to advertisers.
```

```checklist
prompt: Choose the privacy habits you'll keep.
* I never share codes, PINs or passwords with someone who contacts me.
* I think before answering quizzes that ask security-question answers.
* I allow apps only the permissions they need.
* I check my phone's permission settings now and then.
```
