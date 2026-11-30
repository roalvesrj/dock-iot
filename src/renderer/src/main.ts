import '@fontsource-variable/instrument-sans'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import 'vuetify/styles'
import './styles/tokens.css'
import './styles/base.css'
import './styles/settings.css'

import { createApp } from 'vue'
import { createVuetify } from 'vuetify'
import { THEME_NAME } from '@shared/constants'
import App from './App.vue'

const vuetify = createVuetify({
  theme: {
    defaultTheme: THEME_NAME.MIDNIGHT,
    themes: {
      [THEME_NAME.MIDNIGHT]: {
        dark: true,
        colors: {
          background: '#070b10',
          surface: '#0e151e',
          'surface-bright': '#17222e',
          'surface-light': '#121b25',
          primary: '#35d6c2',
          'on-primary': '#06211c',
          secondary: '#8493a5',
          success: '#47dba0',
          info: '#7fb7ff',
          warning: '#f4b94f',
          error: '#ff7a7a',
          'on-background': '#e9eff6',
          'on-surface': '#e9eff6'
        }
      },
      [THEME_NAME.GRAPHITE]: {
        dark: true,
        colors: {
          background: '#0b0c0e',
          surface: '#14161a',
          'surface-bright': '#20242b',
          'surface-light': '#191c21',
          primary: '#8fbaff',
          'on-primary': '#061628',
          secondary: '#8f97a5',
          success: '#5ad9a4',
          info: '#8fbaff',
          warning: '#efb45c',
          error: '#ff8585',
          'on-background': '#f1f3f7',
          'on-surface': '#f1f3f7'
        }
      }
    }
  },
  defaults: {
    VBtn: {
      rounded: 'lg',
      height: 40,
      elevation: 0
    },
    VTextField: {
      variant: 'outlined',
      density: 'comfortable',
      hideDetails: 'auto',
      color: 'primary'
    },
    VTextarea: {
      variant: 'outlined',
      density: 'comfortable',
      hideDetails: 'auto',
      color: 'primary'
    },
    VSelect: {
      variant: 'outlined',
      density: 'comfortable',
      hideDetails: 'auto',
      color: 'primary'
    },
    VSwitch: {
      color: 'primary',
      inset: true,
      hideDetails: 'auto'
    },
    VSlider: {
      color: 'primary',
      hideDetails: 'auto'
    },
    VProgressLinear: {
      color: 'primary',
      rounded: true
    },
    VProgressCircular: {
      color: 'primary'
    },
    VMenu: {
      contentClass: 'app-menu'
    },
    VDialog: {
      scrim: 'rgba(3, 6, 10, 0.74)'
    },
    VCard: {
      rounded: 'xl',
      elevation: 0
    },
    VChip: {
      rounded: 'lg'
    }
  }
})

createApp(App).use(vuetify).mount('#app')
