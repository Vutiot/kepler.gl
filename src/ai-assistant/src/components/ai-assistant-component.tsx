// SPDX-License-Identifier: MIT
// Copyright contributors to the kepler.gl project

import React, {useEffect, useState} from 'react';
import {useDispatch, useSelector} from 'react-redux';
import styled from 'styled-components';
import {textColorLT, theme} from '@kepler.gl/styles';
import {MessageModel, useAssistant} from '@openassistant/core';

// Global fetch interceptor for OpenRouter
const originalFetch = (typeof window !== 'undefined' ? window.fetch : (typeof global !== 'undefined' ? global.fetch : null)) || fetch;
let openRouterApiKey: string | null = null;

const interceptedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input.toString();
  
  // Debug: Log all fetch requests to see what's happening
  console.log('🔍 Fetch request:', url, 'OpenRouter key set:', !!openRouterApiKey);
  
  // Intercept requests to OpenAI API when we're using OpenRouter
  if (url.includes('api.openai.com') && openRouterApiKey && openRouterApiKey.startsWith('sk-or-v1-')) {
    console.log('🔄 Intercepting OpenAI request for OpenRouter:', url);
    
    // Redirect to OpenRouter with original API key
    const openRouterUrl = url.replace('https://api.openai.com/v1', 'https://openrouter.ai/api/v1');
    const modifiedInit = {
      ...init,
      headers: {
        ...init?.headers,
        'Authorization': `Bearer ${openRouterApiKey}`,
        'Content-Type': 'application/json'
      }
    };
    
    console.log('🔄 Redirecting to:', openRouterUrl);
    console.log('🔄 Using original OpenRouter key:', openRouterApiKey?.substring(0, 15) + '...');
    return originalFetch(openRouterUrl, modifiedInit);
  }
  
  return originalFetch(input, init);
};

// We'll set up the fetch interceptor dynamically in the component
import {AiAssistant} from '@openassistant/ui';
import '@openassistant/echarts/dist/index.css';
import '@openassistant/ui/dist/index.css';
import {setScreenCaptured, setStartScreenCapture, updateAiAssistantMessages} from '../actions';
import {
  ASSISTANT_DESCRIPTION,
  ASSISTANT_NAME,
  ASSISTANT_VERSION,
  INSTRUCTIONS,
  PROMPT_IDEAS,
  WELCOME_MESSAGE
} from '../constants';
import {getDatasetContext} from '../tools/utils';
import {setupLLMTools} from '../tools/tools';
import {State} from './ai-assistant-manager';



const StyledAiAssistantComponent = styled.div`
  height: 100%;
  padding-bottom: 4px;

  * {
    font-size: 11px;
  }
`;

export function AiAssistantComponent() {
  const visState = useSelector((state: State) => state.demo.keplerGl.map.visState);
  const aiAssistant = useSelector((state: State) => state.demo.aiAssistant);
  const dispatch = useDispatch();



  // define LLM functions
  const tools = setupLLMTools({visState, aiAssistant, dispatch});

  // enable voice and screen capture
  const enableVoiceAndScreenCapture =
    aiAssistant?.config.provider === 'openai' || 
    aiAssistant?.config.provider === 'google' || 
    aiAssistant?.config.provider === 'openrouter' || false;

  // For OpenRouter, we need to work around the API key validation issue
  // The @openassistant/core library validates OpenAI API keys before using baseUrl
  const getAssistantProps = () => {
    if (aiAssistant?.config.provider === 'openrouter') {
      // Try using a different approach for OpenRouter
      // Use a mock OpenAI key format but ensure the baseUrl is set correctly
      const openRouterKey = aiAssistant?.config.apiKey || '';
      let processedKey = openRouterKey;
      
      // If it's an OpenRouter key, convert it to a format that passes OpenAI validation
      if (openRouterKey.startsWith('sk-or-v1-')) {
        // Create a valid-looking OpenAI key format for validation
        // We'll need the fetch interceptor to work properly
        processedKey = `sk-proj-${openRouterKey.substring(8)}`;
      }
      
      return {
        name: ASSISTANT_NAME,
        description: ASSISTANT_DESCRIPTION,
        version: ASSISTANT_VERSION,
        modelProvider: 'openai', // Use OpenAI provider with custom baseUrl
        model: aiAssistant?.config.model || '',
        apiKey: processedKey,
        baseUrl: 'https://openrouter.ai/api/v1',
        tools
      };
    } else {
      // Standard configuration for other providers
      return {
        name: ASSISTANT_NAME,
        description: ASSISTANT_DESCRIPTION,
        version: ASSISTANT_VERSION,
        modelProvider: aiAssistant?.config.provider || '',
        model: aiAssistant?.config.model || '',
        apiKey: aiAssistant?.config.apiKey || '',
        baseUrl: aiAssistant?.config.baseUrl || '',
        tools
      };
    }
  };

  const assistantProps = getAssistantProps();

  // Set up fetch interceptor and debug logging for OpenRouter
  useEffect(() => {
    if (aiAssistant?.config.provider === 'openrouter') {
      openRouterApiKey = aiAssistant?.config.apiKey || null;
      
      // Set up fetch interceptor dynamically
      if (typeof window !== 'undefined') {
        window.fetch = interceptedFetch;
        console.log('🔧 Fetch interceptor installed on window.fetch');
      } else if (typeof global !== 'undefined') {
        global.fetch = interceptedFetch;
        console.log('🔧 Fetch interceptor installed on global.fetch');
      }
      
      console.log('🔍 OpenRouter Debug Info:', {
        provider: aiAssistant?.config.provider,
        originalApiKey: aiAssistant?.config.apiKey?.substring(0, 15) + '...',
        processedApiKey: assistantProps.apiKey?.substring(0, 15) + '...',
        baseUrl: assistantProps.baseUrl,
        model: assistantProps.model,
        modelProvider: assistantProps.modelProvider,
        interceptorKeySet: !!openRouterApiKey,
        fetchIntercepted: typeof window !== 'undefined' ? window.fetch === interceptedFetch : (typeof global !== 'undefined' ? global.fetch === interceptedFetch : false)
      });
    } else {
      openRouterApiKey = null;
      // Restore original fetch for other providers
      if (typeof window !== 'undefined') {
        window.fetch = originalFetch;
      } else if (typeof global !== 'undefined') {
        global.fetch = originalFetch;
      }
    }
  }, [aiAssistant?.config.provider, aiAssistant?.config.apiKey, assistantProps.apiKey, assistantProps.baseUrl]);

  const [datasetMetaData, setDatasetMetaData] = useState<string>('');

  const [ideas, setIdeas] = useState<{title: string; description: string}[]>([]);

  // get dataset meta data and re-initialize assistant when datasets or layers change
  useEffect(() => {
    const metaData = getDatasetContext(visState?.datasets, visState?.layers || []);
    setDatasetMetaData(metaData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visState?.datasets, visState?.layers]);

  // use dataset meta data in LLM instructions
  const instructions = `${INSTRUCTIONS}\n\n${datasetMetaData}`;

  // generate ideas from LLM
  const {temporaryPrompt} = useAssistant({...assistantProps, instructions});

  const generateIdeas = async () => {
    try {
      const response = await temporaryPrompt({
        prompt: PROMPT_IDEAS,
        temperature: 1.0
      });
      // find [{},{}...] in the text and parse it as json, handling whitespace
      const match = response?.match(/\[\s*\{.*\}\s*\]/s);
      if (match) {
        const json = JSON.parse(match[0]);
        setIdeas(json);
      }
    } catch (error) {
      console.error('Error generating ideas', error);
    }
  };

  useEffect(() => {
    // get ideas UI component
    if (ideas.length === 0 && datasetMetaData.length > 0) {
      generateIdeas();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetMetaData]);

  const onRestartAssistant = () => {
    // clean up aiAssistant state
    dispatch(updateAiAssistantMessages([]));
  };

  const onMessagesUpdated = (messages: MessageModel[]) => {
    dispatch(updateAiAssistantMessages(messages));
  };

  const onScreenshotClick = () => {
    dispatch(setStartScreenCapture(true));
  };

  const onRemoveScreenshot = () => {
    dispatch(setScreenCaptured(''));
  };

  return (
    <StyledAiAssistantComponent className="ai-assistant-component">
      <AiAssistant
        {...assistantProps}
        instructions={instructions}
        theme={theme.textColor === textColorLT ? 'light' : 'dark'}
        welcomeMessage={WELCOME_MESSAGE}
        temperature={aiAssistant?.config.temperature || 0}
        topP={aiAssistant?.config.topP || 0}
        initialMessages={aiAssistant?.messages}
        onMessagesUpdated={onMessagesUpdated}
        enableVoice={enableVoiceAndScreenCapture}
        enableScreenCapture={enableVoiceAndScreenCapture}
        onScreenshotClick={onScreenshotClick}
        screenCapturedBase64={aiAssistant?.screenshotToAsk.screenCaptured || ''}
        onRemoveScreenshot={onRemoveScreenshot}
        onRestartChat={onRestartAssistant}
        fontSize={'text-tiny'}
        botMessageClassName={''}
        githubIssueLink={'https://github.com/keplergl/kepler.gl/issues'}
        ideas={ideas}
        onRefreshIdeas={generateIdeas}
      />
    </StyledAiAssistantComponent>
  );
}
