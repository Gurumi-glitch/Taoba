#!/usr/bin/env bash
# Picks the version the Release workflow builds: writes tag=v<version> to
# $GITHUB_OUTPUT, or nothing when that version has a draft or a Release
# already, or when a pushed tag builds it instead.
set -euo pipefail

tag="v$(jq -r .version package.json)"
api="repos/$GITHUB_REPOSITORY"

if [[ $GITHUB_REF_TYPE == tag ]]; then
	if [[ $GITHUB_REF_NAME != "$tag" ]]; then
		echo "::error::Tag $GITHUB_REF_NAME does not match $tag from package.json."
		exit 1
	fi
elif gh api "$api/git/matching-refs/tags/$tag" |
	jq -e --arg ref "refs/tags/$tag" 'any(.[]; .ref == $ref)' >/dev/null; then
	echo "::notice::$tag is tagged already, so its tag push builds it."
	exit 0
fi

if gh api --paginate "$api/releases?per_page=100" |
	jq -es --arg tag "$tag" 'add | any(.[]; .tag_name == $tag)' >/dev/null; then
	echo "::notice::$tag has a Release or a draft already."
	exit 0
fi

echo "tag=$tag" >>"$GITHUB_OUTPUT"
