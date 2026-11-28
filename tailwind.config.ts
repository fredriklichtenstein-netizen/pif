import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "#00DAB0", // The logo's exact turquoise (brand/logo, 2026-11-28)
          hover: "#00C49E", // Slightly darker for hover
          foreground: "#FFFFFF",
        },
        secondary: {
          DEFAULT: "#36E5BA", // Lighter teal secondary color
          hover: "#20D1A7", // Slightly darker for hover
          foreground: "#FFFFFF",
        },
        accent: {
          DEFAULT: "#E6FFF9", // Very light teal accent
          hover: "#D0F5EE", // Slightly darker for hover
          foreground: "#00725A",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // Brand colours (brand/README.md, from Fredrik 2026-11-28).
        "brand-turquoise": "#00CC99",
        "brand-pink": {
          DEFAULT: "#FF9999",
          hover: "#F58585",
          foreground: "#FFFFFF",
        },
        "brand-blue": "#0066CC",
        "brand-yellow": "#FFCC66",
        // PIF type colors
        "pif-offer": {
          DEFAULT: "hsl(var(--pif-offer))",
          foreground: "hsl(var(--pif-offer-foreground))",
          light: "hsl(var(--pif-offer-light))",
          border: "hsl(var(--pif-offer-border))",
        },
        "pif-wish": {
          DEFAULT: "hsl(var(--pif-wish))",
          foreground: "hsl(var(--pif-wish-foreground))",
          light: "hsl(var(--pif-wish-light))",
          border: "hsl(var(--pif-wish-border))",
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Montserrat', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "fade-out-collapse": {
          "0%": { opacity: "1", transform: "scale(1)" },
          "100%": { opacity: "0", transform: "scale(0.97)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 0.5s ease-out",
        "fade-out-collapse": "fade-out-collapse 0.3s ease-out forwards",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
