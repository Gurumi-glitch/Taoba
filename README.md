# 桃吧！ (Taoba)

A personal app that tells a rider in Taoyuan when their bus will reach their
stop. Data comes from 桃園市政府公車動態系統. It is for personal,
non-commercial use.

## Install

Download the files from the latest Release on GitHub. The repo is private, so
sign in first, in a browser or in the GitHub app. In the commands below,
`<version>` is the Release's version without the `v`, such as `0.1.0`.

### Android

Download `Taoba_<version>_arm64.apk` on the phone and open it. Allow the
browser or the GitHub app to install apps when Android asks. A newer APK
installs over the old one and keeps your Favorites. Uninstalling erases them.

### Arch Linux

Download `PKGBUILD` and `Taoba_<version>_x86_64.tar.gz` into one empty
folder, then run in that folder:

```sh
makepkg -si
```

### Debian and Ubuntu

```sh
sudo apt install ./Taoba_<version>_amd64.deb
```

### Fedora

```sh
sudo dnf install ./Taoba-<version>-1.x86_64.rpm
```

The `.rpm` is not signed. If Fedora refuses it for that reason, install it
with `rpm` and skip the signature check:

```sh
sudo rpm -U --nosignature ./Taoba-<version>-1.x86_64.rpm
```
