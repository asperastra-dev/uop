# UOP

One home for everything on your machine: your projects, local AI models, running services and the ports they use, in one desktop window.

![UOP with a grid of local projects, their sizes and Git state](docs/images/projects.png)

UOP stands for Unified Overview Panel. It runs on Windows, Linux and macOS. Your data stays on your computer: there is no account and nothing is collected.
The only thing UOP asks the internet for is whether there is a newer version, and you can turn that off.

> UOP is a beta. Windows and Linux are tried the most, macOS the least. If something does not work, please [open an issue](https://github.com/asperastra-dev/uop/issues).

## What it does

- **Projects.** All your project folders with a picture, their size, the last change and what is not committed or pushed yet. Add one, or import a whole folder of them.
- **Local models.** Your model files with size, quantization and type, and which ones Ollama, LM Studio, llama.cpp, vLLM or SGLang have in memory right now.
- **Local services.** Start and stop websites, APIs, bots and Docker Compose projects, read their output, and hear about it when one fails.
- **Occupied ports.** Which program holds which port.
- **Library.** Notes, prompts and things to do or watch, with links to your projects.
- **Tools and disk usage.** Versions and paths of your developer tools, and what takes the space.
- **Search.** `Ctrl+K`, or `⌘K` on macOS, finds any of it.

There are two designs, each in light and dark.

An AI can fill UOP in for you: **Settings > Data > Copy guide for an AI** gives you a text to paste into a chat. You see everything before it is added.

## Download

Get the file for your system from the [latest release](https://github.com/asperastra-dev/uop/releases/latest).

| System | File |
| --- | --- |
| Windows 10 and 11 | `UOP_…_x64-setup.exe` |
| Ubuntu, Debian and similar | `UOP_…_amd64.deb` |
| Other Linux systems | `UOP_…_amd64.AppImage` |
| macOS with Apple silicon (M1 or newer) | `UOP_…_aarch64.dmg` |
| macOS with Intel | `UOP_…_x64.dmg` |

UOP is not signed with a paid certificate, so your system may warn you the first time:

- **Windows:** when SmartScreen says that it protected your PC, choose **More info**, then **Run anyway**.
- **macOS:** try to open UOP once. Then go to **System Settings > Privacy & Security**, scroll down to the message about UOP, and choose **Open Anyway**.
- **Linux:** make the AppImage executable, in the properties of the file or with `chmod +x`.

UOP tells you when there is a new version and installs it after a click. It checks that the file comes from the same author.

## Build from source

You need [Node.js](https://nodejs.org) 24.15 or newer, [Rust](https://rustup.rs) 1.90 or newer, and the
[Tauri system packages](https://v2.tauri.app/start/prerequisites/) for your system.

```sh
git clone https://github.com/asperastra-dev/uop.git
cd uop
npm install
npm run tauri dev
```

`npm run tauri build` makes an installer. Run the tests with `npm test`, and with `cargo test` in `src-tauri`.
[docs/development.md](docs/development.md) explains the code and the releases.

## Ideas and bugs

[Open an issue](https://github.com/asperastra-dev/uop/issues) for either. Code needs an agreement first, so please write before you change something for UOP. [CONTRIBUTING.md](CONTRIBUTING.md) tells why.

## License

[PolyForm Noncommercial 1.0.0](LICENSE) with one addition. In short: use UOP for free, also for your own paid work, read its code, and change it for any noncommercial purpose.
Selling it, offering it for a fee or making it part of a commercial product needs a separate license: write to asperastra.dev@gmail.com. The code is there to be read, but UOP is not open source.

The libraries and fonts in UOP keep their own licenses. They are in the program, under **Settings > About > Licenses**.
