# Working on Quest Relay

When investigating a reported problem or auditing route data, carry verified findings through implementation, regeneration and testing in the affected app or addon. Finish with what changed for the player and any remaining evidence gaps. Follow a request for research only when the user explicitly asks for it.

## Publishing on GitHub

Use the repository's publishing account for releases and asset uploads. In a checkout with the `project-gh` alias, use `git project-gh` for every GitHub CLI operation. Before publishing, check that `git project-gh api user --jq .login` matches `git config --local credential.https://github.com.username`. Verify the author and every asset uploader on the draft before making it public.
