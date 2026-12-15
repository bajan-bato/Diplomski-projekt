using backend.Data;
using backend.Dtos;
using backend.Mappers;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace backend.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class AnalysisController : ControllerBase
    {
        private readonly AppDbContext ctx;

        public AnalysisController(AppDbContext ctx)
        {
            this.ctx = ctx;
        }

        [HttpGet]
        public async Task<IActionResult> GetAllAnalyses()
        {
            var analyses = await ctx.Analyses.Select(a => a.ToAnalysisDTO()).ToListAsync();

            return Ok(analyses);
        }

        [HttpGet("{id}")]
        public async Task<IActionResult> GetAnalysisById(int id)
        {
            var analysis = await ctx.Analyses.Where(a => a.Analysisid == id).Select(a => a.ToAnalysisDTO()).FirstOrDefaultAsync();
            
            if (analysis == null)
            {
                return NotFound();
            }
            
            return Ok(analysis);
        }

        [HttpGet("by-suggestion")]
        public async Task<ActionResult<AnalysisWithReviewsDTO>> GetAnalysisBySuggestionIdAndAnalysisId([FromQuery] int suggestionId, [FromQuery] int? analysisId)
        {
            var query = ctx.Analyses.Where(a => a.Reviews.Any(r => r.Issue.Suggestionid == suggestionId));

            var analysis = analysisId.HasValue ? await query.Where(a => a.Analysisid == analysisId).FirstOrDefaultAsync() 
                : await query.OrderByDescending(a => a.Datetime).FirstOrDefaultAsync();

            if (analysis == null)
            {
                return NotFound();
            }

            var analysisNumber = await query.CountAsync(a => a.Datetime <= analysis.Datetime);

            var reviews = await ctx.Reviews.Where(r => r.Analysisid == analysis.Analysisid && r.Issue.Suggestionid == suggestionId)
                .Select(r => r.ToReviewDTO())
                .ToListAsync();

            return new AnalysisWithReviewsDTO
            {
                analysis = analysis.ToAnalysisDTO(),
                analysisNumber = analysisNumber,
                reviews = reviews
            };
        }

        [HttpGet("by-date")]
        public async Task<ActionResult<AnalysisWithReviewsDTO>> GetAnalysisByDate([FromQuery] int suggestionId, [FromQuery] DateTime date)
        {
            var earlierThanDate = date.Date.AddDays(1);

            var query = ctx.Analyses.Where(a => a.Reviews.Any(r => r.Issue.Suggestionid == suggestionId));

            var analysis = await query.Where(a => a.Datetime < earlierThanDate)
                                      .OrderByDescending(a => a.Datetime)
                                      .FirstOrDefaultAsync();

            if (analysis == null)
            {
                return NotFound();
            }

            var analysisNumber = await query.CountAsync(a => a.Datetime <= analysis.Datetime);

            var reviews = await ctx.Reviews.Where(r => r.Issue.Suggestionid == suggestionId && r.Analysisid == analysis.Analysisid)
                                           .Select(r => r.ToReviewDTO())
                                           .ToListAsync();

            return new AnalysisWithReviewsDTO
            {
                analysis = analysis.ToAnalysisDTO(),
                analysisNumber = analysisNumber,
                reviews = reviews
            };
        }
    }
}
