import './scripts/eslint-typescript6.ts';
import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import jsdoc from 'eslint-plugin-jsdoc';
import compat from 'eslint-plugin-compat';
import esX from 'eslint-plugin-es-x';
import tslint from 'typescript-eslint';

export default defineConfig({ ignores: [ 'node_modules/**', 'tests/**', 'dist/**', '*.config.ts' ] }, {
	extends: [
		eslint.configs.recommended,
		jsdoc.configs['flat/recommended-typescript'],
		compat.configs['flat/recommended'],
		esX.configs['restrict-to-es2024'],
		esX.configs['restrict-to-es2024-intl-api'],
		...tslint.configs.recommended,
		...tslint.configs.recommendedTypeChecked
	],
	languageOptions: {
		parser: tslint.parser,
		parserOptions: {
			projectService: true,
			ecmaFeatures: {	impliedStrict: true	},
			tsconfigRootDir: import.meta.dirname,
			allowAutomaticSingleRunInference: true,
			warnOnUnsupportedTypeScriptVersion: false
		}
	},
	settings: {
		lintAllEsApis: true,
		jsdoc: {
			mode: 'typescript',
			structuredTags: {
				template: { name: 'namepath-defining', type: true }
			}
		}
	},
	rules: {
		'jsdoc/check-param-names': [ 'error', { checkDestructured: false	}	],
		'jsdoc/require-param': [ 'error',	{ checkDestructured: false } ],
		'jsdoc/tag-lines': 0,
		'jsdoc/no-defaults': 0,
		'jsdoc/require-jsdoc': [ 'error',	{
				exemptEmptyConstructors: true,
				require: {
					ArrowFunctionExpression: false,
					ClassDeclaration: true,
					FunctionExpression: true,
					MethodDefinition: true
				}
			}
		],
		"comma-dangle": ["error", "never"],
		indent:  ['error', 'tab', { SwitchCase: 1 } ],
		'linebreak-style': ['error', 'unix'],
		quotes: ['error', 'single'],
		semi: ['error', 'always', {
			omitLastInOneLineBlock: true,
			omitLastInOneLineClassBody: true
		}],
		'@typescript-eslint/unbound-method': 'off',
		'@typescript-eslint/restrict-template-expressions': 'off',
		'@typescript-eslint/no-unsafe-enum-comparison': 'off',
		"@typescript-eslint/method-signature-style": ["error", "property"],
		'@typescript-eslint/no-unused-vars': ['error', {
			args: 'all',
			argsIgnorePattern: '^_',
			caughtErrors: 'all',
			caughtErrorsIgnorePattern: '^_',
			destructuredArrayIgnorePattern: '^_',
			varsIgnorePattern: '^_',
			ignoreRestSiblings: true
		}]
	}
}, {
    ...tslint.configs.disableTypeChecked,
    files: ['scripts/**/*.ts']
});
