import '@fontsource-variable/inter'
import '@fontsource-variable/newsreader'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/700.css'
import './styles.css'
import { render } from 'preact'
import { App } from './App'

render(<App />, document.getElementById('app')!)
