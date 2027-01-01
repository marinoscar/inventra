# Inventra

![Inventra: a shelf of household things with one lit up](docs/branding/banner.svg)

Know what you own. Know what happened. Know what needs attention.

Inventra is a second memory for the things a household owns. Photograph a shelf, and it proposes what is there. Ask "do I have a bulb for the hallway lamp?", and it answers from your own records: how many, where, and how it knows. Say "I used two and moved the rest", and it shows the change for you to confirm.

It runs on your own server, and everyday lookups and edits are designed to work with AI switched off.

![Design mock of the Ask screen: a question about a spare bulb, the answer with its source, and two changes waiting for confirmation](docs/branding/screens/ask.png)

*This is the design mock. The screens are not built yet.*

## Status

**Early development.** No inventory feature works yet. The application foundation (sign-in, settings, administration and the app skeleton) is on the [`claude/relaxed-cerf-9hxbse`](https://github.com/marinoscar/inventra/tree/claude/relaxed-cerf-9hxbse) branch and has not been merged here. That branch's README explains how to run it.

The first release is the path from a photo to an answer. Follow it in the [MVP issues](https://github.com/marinoscar/inventra/issues?q=is%3Aissue+label%3Amvp).

## What makes it different

- **A thing, a kind of thing and an amount are separate.** One drill is an asset, a bulb model is a product, and the four bulbs on shelf B are a stock lot.
- **Nothing is overwritten.** Every use, move and correction is a recorded movement, so any count can be explained and undone.
- **AI proposes, you confirm.** A guess from a photo stays a proposal until a person accepts it.
- **Every fact has a source.** You can see whether it was seen, stated, read from a document or inferred.

## Built with

React and MUI, NestJS, Prisma and PostgreSQL, on the [EnterpriseAppBase](https://github.com/marinoscar/EnterpriseAppBase) platform packages.

## Read more

| Read | For |
|---|---|
| [VISION.md](VISION.md) | Where the product is going |
| [docs/branding/](docs/branding/README.md) | Logo files, colours, type and voice |

## License

No license has been chosen yet, so all rights are reserved.
