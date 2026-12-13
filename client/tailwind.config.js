/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        lnct: {
          navy: '#0F2A56',
          navyDark: '#091A36',
          crimson: '#B91C1C',
          gold: '#D97706',
          surface: '#F4F6FA',
        },
      },
    },
  },
  plugins: [],
};
