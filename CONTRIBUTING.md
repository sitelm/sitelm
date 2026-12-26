# Contributing to SiteLM

First off, thank you for considering contributing to SiteLM! It's people like you that make SiteLM such a great tool.

## Development Setup

SiteLM is a Laravel 12 application with an Inertia.js (Vue 3) frontend.

### Prerequisites
- PHP 8.4+
- Node.js & NPM
- PostgreSQL with `pgvector` extension
- Redis (optional but recommended for queues)

### Local Setup
1. **Clone the repository:**
   ```bash
   git clone https://github.com/sitelm/sitelm.git
   cd sitelm
   ```

2. **Install dependencies:**
   ```bash
   composer install
   npm install
   ```

3. **Configure Environment:**
   ```bash
   cp .env.example .env
   php artisan key:generate
   ```
   Edit `.env` and set your database and LLM (OpenAI) credentials.

4. **Run Migrations:**
   ```bash
   php artisan migrate
   ```

5. **Start Development Servers:**
   ```bash
   php artisan serve
   npm run dev
   ```

## Pull Request Process

1. Fork the repo and create your branch from `main`.
2. If you've added code that should be tested, add tests.
3. Ensure the test suite passes (`php artisan test`).
4. Format your code using Laravel Pint (`./vendor/bin/pint`).
5. Update the documentation if you've changed APIs or added features.
6. Submit a Pull Request with a clear description of the changes.

## Coding Standards

- **PHP:** We follow PSR-12 and use Laravel Pint for formatting.
- **Frontend:** Vue 3 with `<script setup>` and Tailwind CSS.
- **Commits:** Follow conventional commits (e.g., `feat:`, `fix:`, `docs:`).

## Security

If you discover a security vulnerability, please send an e-mail to security@sitelm.com instead of opening a public issue.

Thank you for contributing!
