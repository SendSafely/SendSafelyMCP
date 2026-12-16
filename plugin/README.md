# SendSafely plugin for AI

SendSafely is an end-to-end encrypted platform for sending files and running secure Workspaces. This plugin connects your AI assistant to your SendSafely account and adds two skills:

- **Workspace cleanup** finds files nobody has opened in months, superseded versions, empty folders and dormant workspaces, then cleans up only what you approve.
- **Send and receive** lets the AI assistant send files and secure messages, and open packages you received, with all encryption and decryption done where the AI assistant runs its commands, not on SendSafely's servers.

## What's included

### SendSafely connector

The plugin connects to the hosted SendSafely connector at `https://mcp.sendsafely.com/`. You sign in with your SendSafely account (OAuth); no API keys are stored. The connector can list and inspect your packages and workspaces, and manage recipients, roles, files, folders and package settings. It also lets you send and receive packages. The connector never decrypts or reads your files or secure messages, and it doesn't receive the package Keycode unless you choose to have SendSafely email the secure link to your recipients, in which case the Keycode is sent to SendSafely to build those emails. Encryption and decryption happen in the SendSafely send and download views, in apps that can show them, or where the AI assistant runs its commands with the `sendsafely-crypto` skill.

### Skill: Workspace cleanup (`sendsafely-workspace-cleanup`)

The cleanup skill works from metadata: file and folder names, sizes, dates, collaborators and the workspace Activity Log. **It never downloads or decrypts your files or secure messages**, and it doesn't send new files or read contents.

Workspaces fill up with files from finished phases, drafts replaced by later versions, and folders nobody uses. The SendSafely web app shows one folder at a time and doesn't tell you when anyone last opened a file. This skill looks across every folder at once and uses the Activity Log to answer that.

- **Finds:** files not downloaded in a set period (180 days by default, or your own cutoff), superseded versions (`v2`, `final`, `copy`), empty folders, and dormant workspaces with no uploads or downloads.
- **Reports:** each candidate with its folder, size, upload date and last download, plus the total space you could reclaim. Empty folders that look like intentional structure (for example `2022/2023/2024`) are flagged as placeholders, not junk.
- **Cleans up:** archives folders, renames files, or deletes files, folders or whole workspaces, but only the exact list you approve.

Try: *"Clean up my SendSafely workspaces"*, *"What in the Northwind workspace hasn't been opened since March?"*, *"Find empty folders and dormant workspaces in SendSafely"*

### Skill: Send and receive (`sendsafely-crypto`)

Sends files and secure messages through the connector, and downloads packages and Workspace files you want the AI assistant to work with. The skill includes the `sendsafely-crypto` command-line tool, which runs wherever the AI assistant runs its commands (your own computer, or a hosted code sandbox on platforms that use one): it creates the package Keycode, encrypts and decrypts there, and uploads and downloads the encrypted data directly.

- **Sending:** The AI assistant encrypts files it can already read and uploads them. The secure link is saved to a file only you can read, and the AI assistant gives you its path. The Keycode stays out of the conversation unless you ask SendSafely to email the link to your recipients, which the AI assistant explains and confirms first.
- **Receiving:** you give the AI assistant the secure link from a file or the clipboard, so it stays out of the conversation where possible. The AI assistant decrypts the package into a folder where it runs its commands and works with the contents as you ask.
- **Unlike the cleanup skill, this one handles file contents.** The AI assistant can read the files you ask it to send and everything it downloads for you. It warns you before downloading, and before you make files available to it for sending.

Try: *"Send report.pdf to alex@example.com with SendSafely"*, *"Open the SendSafely package I received and summarise the contract"*

## Safety

Workspace cleanup:

- The skill reports first and changes nothing until you approve an exact list in chat.
- It prefers the least destructive option (archive a folder, rename a file) over deleting.
- It only cleans workspaces where you're an Owner or Manager.
- Deletes are permanent. The skill doesn't back files up, so download anything you need first.
- "Not downloaded" doesn't mean "not needed": candidates are presented as suggestions, never as junk.

Send and receive:

- The package Keycode is created and kept where the `sendsafely-crypto` tool runs. When the AI assistant runs commands on your own computer, that is your computer.
- On a platform that runs commands in a hosted code sandbox, that sandbox takes the place of your computer: the Keycode, the files you send and anything you download are held and decrypted there, on that platform's infrastructure. The skill tells you this before you upload or download. Use the send and download views, or a tool that runs on your own computer, if that is not acceptable.
- The one exception is when you choose to have SendSafely email the secure link to your recipients: the Keycode is then sent through the connector to SendSafely to build those emails, and it appears in the conversation. The AI assistant explains this and asks first. Otherwise the Keycode never leaves the place the tool runs, and the AI assistant doesn't print it or a full secure link in the conversation.
- Files are encrypted before upload and decrypted only where the tool runs. SendSafely's servers never see them unencrypted.

## Downloads

Each release attaches ready-to-upload zips, for platforms that install a plugin or a skill from a file:

- [`sendsafely-plugin.zip`](https://github.com/SendSafely/SendSafelyMCP/releases/latest/download/sendsafely-plugin.zip): the whole plugin.
- [`sendsafely-crypto.zip`](https://github.com/SendSafely/SendSafelyMCP/releases/latest/download/sendsafely-crypto.zip): the send and receive skill on its own.
- [`sendsafely-workspace-cleanup.zip`](https://github.com/SendSafely/SendSafelyMCP/releases/latest/download/sendsafely-workspace-cleanup.zip): the workspace cleanup skill on its own.

A skill uploaded on its own still needs the SendSafely connector (`https://mcp.sendsafely.com/`) added to the same account.

## Requirements

- A SendSafely account. Workspace cleanup needs Workspaces. Some tools depend on your plan and permissions; when one isn't available, the skill skips that step and tells you.
- For send and receive with the `sendsafely-crypto` skill: the AI assistant must be able to run commands, on your computer or in a hosted code sandbox, with Node.js 24 or later and outbound HTTPS access to SendSafely storage.
- An AI assistant with plugin or skill support.

## Support

- Help center: https://support.sendsafely.com/hc/en-us
- Privacy policy: https://explore.sendsafely.com/privacy/
- Terms: https://explore.sendsafely.com/terms/

## License

Apache License 2.0. See [LICENSE](LICENSE).

The `sendsafely-crypto` command-line tool uses OpenPGP.js, which is licensed under LGPL-3.0-or-later and ships unmodified, as the files it publishes, in the skill's `scripts/vendor/` folder. See [NOTICE](skills/sendsafely-crypto/NOTICE) and [LICENSE](skills/sendsafely-crypto/LICENSE) in the skill's folder.
