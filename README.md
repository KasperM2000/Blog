# Blog

A simple blog project with a REST API and a React frontend. It uses Fastify, TypeScript, PostgreSQL, and Vite.

## Features

- Create an account, sign in, and manage your posts
- Add tags and comments to posts
- Change the page color or switch between light and dark mode

## Requirements

- Node.js 22.18 or newer
- PostgreSQL

## Setup

Open a terminal in the `Blog` folder:

```bash
cd Blog
npm install
```

Create a PostgreSQL database named `min_blog_database`, then copy the example environment file and add your database connection details:

```bash
cp .env.example .env
```

Edit `Blog/.env` and set `DATABASE_URL` to your PostgreSQL connection string. For example:

```text
DATABASE_URL=postgresql://YOUR_USERNAME:YOUR_PASSWORD@localhost:5432/min_blog_database
```

Create the tables by running this from the `Blog` folder:

```bash
psql -d min_blog_database -f database/schema.sql
```

## Run the app

Start the API in one terminal:

```bash
npm run dev
```

Start the React frontend in another terminal, also from the `Blog` folder:

```bash
npm run dev:react
```

Open the frontend at [http://localhost:5173](http://localhost:5173). The API runs at [http://localhost:3000](http://localhost:3000).

## Useful commands

Run these from the `Blog` folder:

```bash
npm test
npm run typecheck:react
npm run build
npm run build:react
```

