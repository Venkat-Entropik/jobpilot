import { extendTheme, type ThemeConfig } from '@chakra-ui/react';

const config: ThemeConfig = { initialColorMode: 'system', useSystemColorMode: false };

export const theme = extendTheme({
  config,
  fonts: { heading: `Inter, system-ui, -apple-system, 'Segoe UI', sans-serif`, body: `Inter, system-ui, -apple-system, 'Segoe UI', sans-serif` },
  colors: {
    brand: { 50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81' },
  },
  styles: {
    global: (p: { colorMode: string }) => ({ body: { bg: p.colorMode === 'dark' ? 'gray.900' : 'gray.50' } }),
  },
  components: {
    Button: { defaultProps: { colorScheme: 'brand' }, baseStyle: { borderRadius: 'lg' } },
    Switch: { defaultProps: { colorScheme: 'brand' } },
    Checkbox: { defaultProps: { colorScheme: 'brand' } },
    Tabs: { defaultProps: { colorScheme: 'brand' } },
    Input: { defaultProps: { focusBorderColor: 'brand.400' } },
    Textarea: { defaultProps: { focusBorderColor: 'brand.400' } },
    Select: { defaultProps: { focusBorderColor: 'brand.400' } },
    NumberInput: { defaultProps: { focusBorderColor: 'brand.400' } },
  },
});
