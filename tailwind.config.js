/** Tailwind solo para la v2 (public/). Compilar con: npm run css */
/** @type {import('tailwindcss').Config} */
module.exports = {
    content: ['./public/**/*.{html,js}'],
    theme: {
        extend: {
            fontFamily: {
                sans: ['"Segoe UI"', 'system-ui', '-apple-system', 'Roboto', 'Arial', 'sans-serif'],
            },
        },
    },
    plugins: [],
};
