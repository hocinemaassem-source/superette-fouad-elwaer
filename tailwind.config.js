/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Cairo', 'Tajawal', 'Noto Sans Arabic', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
