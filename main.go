package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

// RequestPayload represents the incoming JSON containing URLs
type RequestPayload struct {
	URLs []string `json:"urls"`
}

// ResultPayload represents the formatted response for each URL
type ResultPayload struct {
	URL     string `json:"url"`
	Title   string `json:"title"`
	Status  any    `json:"status"` // Can be int or string (e.g. "Error", "Timeout")
	Favicon string `json:"favicon"`
	IsLive  bool   `json:"isLive"`
	Error   string `json:"error,omitempty"`
}

var (
	titleRegex     = regexp.MustCompile(`(?i)<title[^>]*>([^<]+)</title>`)
	ogTitleRegex   = regexp.MustCompile(`(?i)<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']`)
	iconRegex1     = regexp.MustCompile(`(?i)<link[^>]*rel=["'](?:shortcut )?icon["'][^>]*href=["']([^"']+)["']`)
	iconRegex2     = regexp.MustCompile(`(?i)<link[^>]*href=["']([^"']+)["'][^>]*rel=["'](?:shortcut )?icon["']`)
	appleIconRegex = regexp.MustCompile(`(?i)<link[^>]*rel=["']apple-touch-icon["'][^>]*href=["']([^"']+)["']`)

	// Global HTTP Client to reuse connections (Connection Pooling)
	httpClient = &http.Client{
		Timeout: 5 * time.Second,
	}
)

func processURL(targetURL string) ResultPayload {
	if !strings.HasPrefix(targetURL, "http://") && !strings.HasPrefix(targetURL, "https://") {
		targetURL = "https://" + targetURL
	}

	result := ResultPayload{
		URL:    targetURL,
		Title:  targetURL,
		IsLive: false,
	}

	// Validate URL
	parsedURL, err := url.Parse(targetURL)
	if err != nil || parsedURL.Scheme == "" || parsedURL.Host == "" {
		result.Status = "Error"
		result.Error = "Invalid URL"
		return result
	}

	// Using global httpClient for better connection pooling

	req, err := http.NewRequest("GET", targetURL, nil)
	if err != nil {
		result.Status = "Error"
		result.Error = err.Error()
		return result
	}

	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36")

	resp, err := httpClient.Do(req)
	if err != nil {
		if strings.Contains(err.Error(), "Timeout") || strings.Contains(err.Error(), "context deadline exceeded") {
			result.Status = "Timeout"
		} else {
			result.Status = "Error"
		}
		result.Error = err.Error()
		return result
	}
	defer resp.Body.Close()

	result.Status = resp.StatusCode
	if resp.StatusCode >= 200 && resp.StatusCode < 400 {
		result.IsLive = true
	}

	contentType := resp.Header.Get("Content-Type")
	if strings.Contains(strings.ToLower(contentType), "text/html") {
		// Read body up to 100KB to prevent memory issues on huge pages
		bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 100*1024))
		if err == nil {
			bodyText := string(bodyBytes)

			// Extract Title
			if matches := titleRegex.FindStringSubmatch(bodyText); len(matches) > 1 {
				result.Title = strings.TrimSpace(matches[1])
			} else if matches := ogTitleRegex.FindStringSubmatch(bodyText); len(matches) > 1 {
				result.Title = strings.TrimSpace(matches[1])
			}

			// Extract Favicon
			faviconURL := ""
			if matches := iconRegex1.FindStringSubmatch(bodyText); len(matches) > 1 {
				faviconURL = matches[1]
			} else if matches := iconRegex2.FindStringSubmatch(bodyText); len(matches) > 1 {
				faviconURL = matches[1]
			} else if matches := appleIconRegex.FindStringSubmatch(bodyText); len(matches) > 1 {
				faviconURL = matches[1]
			}

			if faviconURL != "" {
				if strings.HasPrefix(faviconURL, "data:") {
					result.Favicon = faviconURL
				} else if strings.HasPrefix(faviconURL, "//") {
					result.Favicon = "https:" + faviconURL
				} else if strings.HasPrefix(faviconURL, "/") {
					result.Favicon = fmt.Sprintf("%s://%s%s", parsedURL.Scheme, parsedURL.Host, faviconURL)
				} else if !strings.HasPrefix(faviconURL, "http") {
					// Relative without leading slash
					basePath := parsedURL.Path
					if !strings.HasSuffix(basePath, "/") {
						lastSlashIdx := strings.LastIndex(basePath, "/")
						if lastSlashIdx != -1 {
							basePath = basePath[:lastSlashIdx+1]
						} else {
							basePath = "/"
						}
					}
					result.Favicon = fmt.Sprintf("%s://%s%s%s", parsedURL.Scheme, parsedURL.Host, basePath, faviconURL)
				} else {
					result.Favicon = faviconURL
				}
			}
		}
	}

	// Default favicon strategy
	if result.Favicon == "" && parsedURL.Host != "" {
		result.Favicon = fmt.Sprintf("%s://%s/favicon.ico", parsedURL.Scheme, parsedURL.Host)
	}

	return result
}

func handleFetch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var payload RequestPayload
	err := json.NewDecoder(r.Body).Decode(&payload)
	if err != nil || len(payload.URLs) == 0 {
		http.Error(w, `{"error": "Expected an array of URLs"}`, http.StatusBadRequest)
		return
	}

	var wg sync.WaitGroup
	results := make([]ResultPayload, len(payload.URLs))

	// Limit concurrency to 20 to preserve file descriptors and prevent memory exhaustion
	sem := make(chan struct{}, 20)

	// Process URLs concurrently using Goroutines
	for i, targetURL := range payload.URLs {
		wg.Add(1)
		go func(index int, urlToFetch string) {
			defer wg.Done()
			sem <- struct{}{} // Acquire token
			results[index] = processURL(urlToFetch)
			<-sem // Release token
		}(i, targetURL)
	}

	wg.Wait() // Wait for all web requests to finish

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(results)
}

func main() {
	// Serve static files from the "public" directory
	fs := http.FileServer(http.Dir("./public"))
	http.Handle("/", fs)

	// API endpoint for fetching URLs
	http.HandleFunc("/api/fetch", handleFetch)

	fmt.Println("🚀 Go Backend Server running on http://127.0.0.1:5050")
	fmt.Println("Press CTRL+C to stop the server.")
	
	log.Fatal(http.ListenAndServe("127.0.0.1:5050", nil))
}
