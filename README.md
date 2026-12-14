# PrepShelf — Recipe & Macro Meal Prep Manager

A full-stack web application built with Node.js, Express, SQLite, and vanilla JavaScript.

## Setup & Local Run
1. Install dependencies: `npm install`
2. Create environment file: `cp .env.example .env`
3. Start the server: `npm start`
4. Open `http://localhost:3000` (Default Admin: `admin` / `Admin123!`)

## 15 Implemented Core Features
1. User Registration with input validation
2. Secure User Login with HttpOnly session cookies
3. User Logout
4. Role-Based Access Control (User / Admin)
5. User Dietary / Macro Goal Note View & Update
6. Create Recipe with Category & Protein Tracking
7. View Recipe List with Empty State & Live Macro Summary
8. Edit Existing Recipe
9. Delete Recipe with Confirmation
10. Toggle Recipe Favorite Status
11. Filter by Favorites (All / Favorites Only)
12. Filter by Category (Breakfast, High-Protein Meal, Baking, Snack)
13. Real-Time Keyword Search (Title & Ingredients)
14. Export Recipes to JSON
15. Admin User & Role Management Panel