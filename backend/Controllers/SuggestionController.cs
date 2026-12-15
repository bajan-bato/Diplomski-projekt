using System;
using backend.Data;
using backend.Mappers;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class SuggestionController : ControllerBase
    {
        private readonly AppDbContext ctx;

        public SuggestionController(AppDbContext ctx)
        {
            this.ctx = ctx;
        }

        [HttpGet]
        public async Task<IActionResult> GetAllSuggestions()
        {
            var suggestions = await ctx.Suggestions
                .Include(s => s.Issues)
                    .ThenInclude(i => i.Reviews)
                .Select(s => s.ToSuggestionDTO())
                .ToListAsync();

            return Ok(suggestions);
        }

        [HttpGet("{id}")]
        public async Task<IActionResult> GetSuggestionById(int id)
        {
            var suggestion = await ctx.Suggestions
                .Include(s => s.Issues)
                    .ThenInclude(i => i.Reviews)
                .Where(s => s.Suggestionid == id)
                .Select(s => s.ToSuggestionDTO())
                .FirstOrDefaultAsync();

            if (suggestion == null)
            {
                return NotFound();
            }

            return Ok(suggestion);
        }

        [HttpGet("package/{packageId}")]
        public async Task<IActionResult> GetSuggestionsByPackageId(string packageId)
        {
            var suggestions = await ctx.Suggestions
                .Include(s => s.Issues)
                    .ThenInclude(i => i.Reviews)
                .Where(s => s.Packageid == packageId)
                .Select(s => s.ToSuggestionDTO())
                .ToListAsync();

            return Ok(suggestions);
        }
    }
}
