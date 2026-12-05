import { GoogleGenAI } from "@google/genai";

export const generateRoute = async (prompt: string): Promise<string> => {
  if (!process.env.API_KEY) {
    throw new Error("API Key is missing. Please select an API Key.");
  }

  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const systemInstruction = `
    You are an expert GIS assistant. 
    Your task is to generate valid GPX (GPS Exchange Format) XML data based on the user's request.
    The GPX should contain a <trk> with a <trkseg> containing a reasonable number of <trkpt> (track points) to simulate a path.
    
    GUIDELINES:
    1. If the user specifies a city (e.g., Warsaw, London), use real coordinate ranges for that city.
    2. If the user specifies a distance (e.g., 35km), ensure the path is long enough by creating a winding route or a loop.
    3. Ensure the path follows logical road-like or path-like structures (not jumping randomly).
    4. Return ONLY the raw GPX XML string. Do not use Markdown code blocks.
    5. Include 'lat', 'lon', and 'ele' (altitude) attributes.
  `;

  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Generate a GPX route for: ${prompt}. Make it detailed (approx 50-100 points) to ensure a smooth simulation for longer distances.`,
    config: {
      systemInstruction: systemInstruction,
      temperature: 0.3, // Slightly higher than 0.2 to allow for more creativity in route pathing
    }
  });

  let text = response.text || "";
  
  // Clean up any potential markdown formatting the model might still add despite instructions
  text = text.replace(/```xml/g, '').replace(/```gpx/g, '').replace(/```/g, '').trim();

  return text;
};