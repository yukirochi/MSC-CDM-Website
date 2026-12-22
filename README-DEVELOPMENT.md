# Development and Contribution Guide

This guide explains how contributors work on the project and how changes reach the deployed `main` branch.

## Branches

- `main` — deployed production branch
- `develop` — development and testing branch
- `feature/*` — individual contributor changes

Never push unfinished work directly to `main`.

## Outside contributor workflow

### 1. Get repository access

An outside contributor must either:

- Be invited as a GitHub collaborator with Write access, or
- Fork the repository and work from their own copy.

### 2. Create a feature branch

For a collaborator:

```powershell
git clone https://github.com/yukirochi/MSC-CDM-Website.git
cd "MSC-CDM-Website"
git switch develop
git pull origin develop
git switch -c feature/their-change
```

For a fork:

```powershell
git clone https://github.com/THEIR-USERNAME/MSC-CDM-Website.git
cd "MSC-CDM-Website"
git switch develop
git pull origin develop
git switch -c feature/their-change
```

Replace `feature/their-change` with a short, descriptive branch name.

### 3. Make and test changes

After editing:

```powershell
npm ci
npm run lint
npm run build
```

Fix any lint or build errors before committing.

### 4. Commit and push

```powershell
git add .
git commit -m "Describe the change"
git push -u origin feature/their-change
```

The push goes to the contributor's current feature branch, not `main`.

### 5. Open a Pull Request to `develop`

For a collaborator, use:

```text
feature/their-change → develop
```

For a fork, use:

```text
their fork:feature/their-change → yukirochi/MSC-CDM-Website:develop
```

GitHub Actions automatically runs:

- `npm ci`
- `npm run lint`
- `npm run build`

The Pull Request must pass CI before it is merged.

## Maintainer review and merge

The maintainer manually reviews every Pull Request.

Check:

- The changed files
- Whether the feature works
- Whether the change introduces bugs or security issues
- Whether secrets or unnecessary files were added
- Whether the code follows the existing project style

On GitHub:

1. Open the Pull Request.
2. Select **Files changed**.
3. Review the code.
4. Approve it, request changes, or leave comments.
5. Merge it into `develop` only after the review and CI checks pass.

CI checks syntax, linting, and builds. It does not replace manual review.

## Test `develop` locally

After merging a Pull Request:

```powershell
git switch develop
git pull origin develop
vercel dev --listen 3000
```

Open:

```text
http://localhost:3000
```

Test the merged feature before promoting it to production.

## Promote `develop` to `main`

On GitHub, open a Pull Request:

```text
develop → main
```

The maintainer manually reviews it and confirms the CI checks pass.

After merging:

- `main` contains the production-ready code.
- Vercel deploys the merged `main` branch.
- No direct push to `main` is required.

## Complete flow

```text
Outside contributor feature branch
              ↓ Pull Request
          develop branch
              ↓ Test and review
     develop → main Pull Request
              ↓ Merge
          main branch
              ↓ Vercel deployment
      Production website
```
