# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React, JavaScript, and Vite. Local prototype first. Firebase Firestore is the requested data service; the local development path uses the Firebase Emulator Suite because this workspace has no live Firebase project configuration or CLI login.

## Users

Primary user: a school administrator using the Classify web portal to manage school records and operations. Teachers use a separate teacher workspace, and students use a separate mobile companion.

## Product Purpose

Give school administrators one web workspace for accounts, classes, academic setup, schedules, school operations, and reports. Success means administrators can maintain the shared school data that teachers and students rely on.

## Positioning

The product is a role-based school ecosystem: student mobile, teacher desktop, and school-admin web clients share a central backend and database.

## Operating Context

The admin portal is used by Indonesian schools to set up academic years, classes, teachers, schedules, school hours, calendars, attendance, class dues, uniforms, duty rosters, extracurriculars, and announcements. The current work is a local prototype.

## Capabilities and Constraints

- The admin portal should show school-wide summaries and manage users, classes, academic data, attendance, payments, announcements, reports, exports, and backups.
- The system requires role-based access control, consistent shared data, and traceable changes to sensitive records such as grades, attendance, accounts, and payments.
- The student app reference includes schedules, assignments, exams, reminders, grades, flashcards, and a PDF bookshelf. Those student study tools are outside the admin portal's core scope.
- The interface language is Indonesian, as confirmed by the user.
- The user selected React, JavaScript, Vite, and a local prototype workflow.
- Firebase Firestore is requested. A live project ID, web app configuration, service account, and production database region are not available in this workspace; production connection remains open.
- Any prototype records and dashboard totals are synthetic and must be labeled as demo data.

## Evidence on Hand

- `C:/Users/IDEAPAD SLIM 5/Downloads/Pembagian_3_Aplikasi_Berdasarkan_Pengguna.docx` describes the three user roles, app responsibilities, shared backend, and access-control expectations.
- `C:/Users/IDEAPAD SLIM 5/Downloads/WhatsApp Video 2026-12-07 at 08.10.03.mp4` demonstrates the student companion, not the admin portal.
- The user-provided app screenshot is visual inspiration for rounded cards, pastel lavender and mint accents, and a friendly learning-product tone.
- No production school data, approved school logo, user research, or live Firebase configuration has been provided.

## Product Principles

1. Give each role a workspace that fits its responsibilities.
2. Keep school records consistent across the three clients.
3. Protect data with role-based access and make sensitive changes traceable.
4. Use Indonesian school terminology and mark prototype data as synthetic.
