import dotenv from 'dotenv';

// Let the project .env define the local configuration, even if the host
// shell has an unrelated PORT variable set.
dotenv.config({ override: true });

const parsedPort = Number.parseInt(process.env.PORT ?? '5000', 10);

if (Number.isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
  throw new Error('PORT must be a number between 1 and 65535.');
}

export const config = Object.freeze({
  port: parsedPort,
});
