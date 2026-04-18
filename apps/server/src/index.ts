import { buildApp } from './app.js'
import { config } from './config.js'
import { installShutdownHooks } from './shutdown.js'

const app = await buildApp()
installShutdownHooks(app)

app.listen({ port: config.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exit(1)
})
